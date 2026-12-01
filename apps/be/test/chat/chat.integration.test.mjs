import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { env } from 'node:process';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { runMigrations } from '../../dist/db/migrate.js';
import { ChatService } from '../../dist/chat/chat.service.js';

const databaseUrl = env.DATABASE_URL;
const redisUrl = env.REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error('Set isolated DATABASE_URL and REDIS_URL for chat integration tests');
async function fixture(provider) {
  const pool=new Pool({connectionString:databaseUrl});
  const redis=new Redis(redisUrl,{lazyConnect:true});
  await redis.connect(); await runMigrations(pool);
  const owner=randomUUID();
  await pool.query("INSERT INTO accounts(id,email,password_hash,role,activated_at) VALUES($1,$2,'synthetic','USER',NOW())",[owner,`${owner}@example.test`]);
  return {pool,redis,owner,chat:new ChatService(pool,redis,provider),close:async()=>{await pool.query('DELETE FROM accounts WHERE id=$1',[owner]);await pool.end();await redis.quit();}};
}
test('known out-of-scope messages refuse without invoking a provider; completed message replays', async()=>{
  const f=await fixture({route(){throw new Error('must not call');},next(){throw new Error('must not call');},review(){throw new Error('must not call');}});
  try {
    const {id}=await f.chat.createConversation(f.owner);
    const input={message:'Hôm nay thời tiết như nào?',clientMessageId:randomUUID()};
    const a=await f.chat.sendMessage(f.owner,id,input);
    assert.equal(a.kind,'REFUSAL'); assert.deepEqual(a.sources,[]); assert.equal(a.action,undefined);
    assert.deepEqual(await f.chat.sendMessage(f.owner,id,input),a);
    await assert.rejects(f.chat.sendMessage(f.owner,id,{...input,message:'different'}),e=>e.code==='CHAT_MESSAGE_CONFLICT');
    const history=await f.chat.getConversation(f.owner,id);
    assert.equal(history.messages.length,2);
    await assert.rejects(f.chat.getConversation(randomUUID(),id),e=>e.code==='CHAT_NOT_FOUND');
  } finally {await f.close();}
});
test('domain reads scope results and prevent foreign note content from entering model context',async()=>{
  let turns=0; const seen=[];
  const foreignId=randomUUID();
  const provider={
    route:async()=>({decision:'ALLOW',request:'Tìm ghi chú',hasOutside:false}),
    next:async(contents)=>{seen.push(JSON.stringify(contents));turns++;return turns===1?{parts:[{functionCall:{name:'get_note',args:{noteId:foreignId}}}],calls:[{name:'get_note',args:{noteId:foreignId}}],text:''}:{parts:[{text:'Không tìm thấy ghi chú phù hợp.'}],calls:[],text:'Không tìm thấy ghi chú phù hợp.'};},
    review:async()=>true,
  };
  const f=await fixture(provider);
  const foreignOwner=randomUUID();
  try {
    await f.pool.query("INSERT INTO accounts(id,email,password_hash,role,activated_at) VALUES($1,$2,'synthetic','USER',NOW())",[foreignOwner,`${foreignOwner}@example.test`]);
    await f.pool.query("INSERT INTO notes(id,owner_id,title,body,starts_at) VALUES($1,$2,'Private','never-disclose-this-text',NOW())",[foreignId,foreignOwner]);
    const {id}=await f.chat.createConversation(f.owner);
    const answer=await f.chat.sendMessage(f.owner,id,{message:'Tìm ghi chú',clientMessageId:randomUUID()});
    assert.deepEqual(answer.sources,[]);
    assert.ok(seen.every(s=>!s.includes('never-disclose-this-text')));
  } finally {await f.pool.query('DELETE FROM accounts WHERE id=$1',[foreignOwner]);await f.close();}
});
test('an unsafe model answer never persists a hidden write proposal',async()=>{
  let turn=0;
  const args={title:'Draft',scheduledDate:'2026-12-02',startTime:'20:00',endTime:'21:00'};
  const call={name:'propose_task_create',args};
  const f=await fixture({route:async()=>({decision:'ALLOW',request:'Tạo công việc',hasOutside:false,mode:'WRITE'}),next:async()=>++turn===1?{parts:[{functionCall:call}],calls:[call],text:''}:{parts:[{text:'Ngày mai trời đẹp.'}],calls:[],text:'Ngày mai trời đẹp.'},review:async()=>false});
  try {
    const {id}=await f.chat.createConversation(f.owner);
    const answer=await f.chat.sendMessage(f.owner,id,{message:'Tạo công việc học',clientMessageId:randomUUID()});
    assert.equal(answer.kind,'REFUSAL'); assert.equal(answer.action,undefined);
    assert.equal((await f.pool.query('SELECT COUNT(*) FROM chat_actions WHERE owner_id=$1',[f.owner])).rows[0].count,'0');
    assert.equal((await f.pool.query('SELECT COUNT(*) FROM tasks WHERE owner_id=$1',[f.owner])).rows[0].count,'0');
  }finally{await f.close();}
});

test('multi-step tool chain resolves task lookup before proposing update and allows write-mode weather titles', async () => {
  const existingTaskId = randomUUID();
  let turn = 0;
  const provider = {
    async route() {
      return {
        decision: 'ALLOW',
        request: 'Kiểm tra dự báo thời tiết lúc 20:00',
        hasOutside: false,
        mode: 'WRITE',
      };
    },
    async next(contents) {
      turn += 1;
      if (turn === 1) {
        const call = { name: 'list_tasks', args: { q: 'thời tiết' } };
        return { parts: [{ functionCall: call }], calls: [call], text: '' };
      }
      if (turn === 2) {
        const toolResults = JSON.stringify(contents.at(-1));
        assert.ok(toolResults.includes(existingTaskId));
        const call = {
          name: 'propose_task_update',
          args: { taskId: existingTaskId, startTime: '20:00', endTime: '20:15' },
        };
        return { parts: [{ functionCall: call }], calls: [call], text: '' };
      }
      return {
        parts: [{ text: 'Mình đã chuẩn bị đề xuất cập nhật công việc.' }],
        calls: [],
        text: 'Mình đã chuẩn bị đề xuất cập nhật công việc.',
      };
    },
    async review() {
      return true;
    },
  };
  const f = await fixture(provider);
  try {
    await f.pool.query(
      `INSERT INTO tasks (id, owner_id, title, scheduled_date, start_time, end_time, progress)
       VALUES ($1, $2, 'Kiểm tra thời tiết', '2026-12-02', '08:00', '08:15', 'TODO')`,
      [existingTaskId, f.owner],
    );
    const { id } = await f.chat.createConversation(f.owner);
    const reply = await f.chat.sendMessage(f.owner, id, {
      message: 'Sửa việc kiểm tra dự báo thời tiết sang 20h',
      clientMessageId: randomUUID(),
    });
    assert.equal(reply.kind, 'ANSWER');
    assert.equal(reply.action?.kind, 'UPDATE_TASK');
    assert.equal(reply.action?.after?.startTime, '20:00:00');
  } finally {
    await f.close();
  }
});

test('weekly review context tool succeeds with empty or range args and feeds propose_note_create', async () => {
  let turn = 0;
  const provider = {
    async route() {
      return {
        decision: 'ALLOW',
        request: 'Tổng kết tuần này và đề xuất tạo ghi chú Tổng kết tuần',
        hasOutside: false,
        mode: 'WRITE',
      };
    },
    async next(contents) {
      turn += 1;
      if (turn === 1) {
        const call = { name: 'get_weekly_review_context', args: { range: 'week' } };
        return { parts: [{ functionCall: call }], calls: [call], text: '' };
      }
      if (turn === 2) {
        const toolResults = JSON.stringify(contents.at(-1));
        assert.ok(!toolResults.includes('"error"'), `Unexpected tool error: ${toolResults}`);
        assert.ok(toolResults.includes('Việc tuần này'));
        const call = {
          name: 'propose_note_create',
          args: {
            title: 'Tổng kết tuần',
            content: 'Đã hoàn thành: Việc tuần này',
          },
        };
        return { parts: [{ functionCall: call }], calls: [call], text: '' };
      }
      return {
        parts: [{ text: 'Mình đã tổng hợp và tạo bản nháp ghi chú Tổng kết tuần.' }],
        calls: [],
        text: 'Mình đã tổng hợp và tạo bản nháp ghi chú Tổng kết tuần.',
      };
    },
    async review() {
      return true;
    },
  };
  const f = await fixture(provider);
  try {
    await f.pool.query(
      `INSERT INTO tasks (id, owner_id, title, scheduled_date, start_time, end_time, progress, completed_at)
       VALUES ($1, $2, 'Việc tuần này', (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, '09:00', '10:00', 'DONE', NOW())`,
      [randomUUID(), f.owner],
    );
    const { id } = await f.chat.createConversation(f.owner);
    const reply = await f.chat.sendMessage(f.owner, id, {
      message: 'Tổng kết tuần này và đề xuất tạo ghi chú Tổng kết tuần.',
      clientMessageId: randomUUID(),
    });
    assert.equal(reply.kind, 'ANSWER');
    assert.equal(reply.action?.kind, 'CREATE_NOTE');
    assert.equal(reply.action?.after?.title, 'Tổng kết tuần');
  } finally {
    await f.close();
  }
});

test('auto-schedule query with zero overdue tasks checks tools and replies clearly without REFUSAL', async () => {
  let turn = 0;
  const provider = {
    async route() {
      return {
        decision: 'ALLOW',
        request: 'Xếp các công việc quá hạn hoặc chưa xếp lịch vào khoảng trống từ 2026-11-30 đến 2026-12-06.',
        hasOutside: false,
        mode: 'WRITE',
      };
    },
    async next() {
      turn += 1;
      if (turn === 1) {
        return {
          parts: [
            { functionCall: { name: 'list_tasks', args: { overdue: true, page: 1 } } },
            { functionCall: { name: 'get_free_slots', args: { dateFrom: '2026-11-30', dateTo: '2026-12-06', minMinutes: 30 } } },
          ],
          calls: [
            { name: 'list_tasks', args: { overdue: true, page: 1 } },
            { name: 'get_free_slots', args: { dateFrom: '2026-11-30', dateTo: '2026-12-06', minMinutes: 30 } },
          ],
          text: '',
        };
      }
      return {
        parts: [{ text: 'Hiện tại bạn không có công việc quá hạn nào cần xếp lại. Bạn vẫn còn nhiều khung giờ trống từ 07:00-22:00 trong tuần; hãy nêu tên một công việc cụ thể nếu muốn mình đề xuất đổi lịch.' }],
        calls: [],
        text: 'Hiện tại bạn không có công việc quá hạn nào cần xếp lại. Bạn vẫn còn nhiều khung giờ trống từ 07:00-22:00 trong tuần; hãy nêu tên một công việc cụ thể nếu muốn mình đề xuất đổi lịch.',
      };
    },
    async review() {
      return true;
    },
  };
  const f = await fixture(provider);
  try {
    const { id } = await f.chat.createConversation(f.owner);
    const reply = await f.chat.sendMessage(f.owner, id, {
      message: 'Xếp các công việc quá hạn hoặc chưa xếp lịch vào khoảng trống từ 2026-11-30 đến 2026-12-06.',
      clientMessageId: randomUUID(),
    });
    assert.equal(reply.kind, 'ANSWER');
    assert.ok(reply.reply.includes('không có công việc quá hạn'));
  } finally {
    await f.close();
  }
});
