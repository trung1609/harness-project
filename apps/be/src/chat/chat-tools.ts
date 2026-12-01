import type { FunctionDeclaration } from '@google/genai';
import type { Pool } from 'pg';
import { ValidationAppException } from '../common/exceptions/domain-exceptions.js';
import { NotesRepository } from '../notes/notes.repository.js';
import { NotesService } from '../notes/notes.service.js';
import { TasksRepository } from '../tasks/tasks.repository.js';
import { TasksService } from '../tasks/tasks.service.js';
import { validateSameDaySlot, type TaskProgress } from '../tasks/task-status.js';
import { ChatReadRepository, type ChatTaskFilter } from './chat-read.repository.js';
import { onlyFields, validateChatDate, validateUuid } from './chat-validation.js';
import type { ChatSource } from './chat.types.js';

const text={type:'string'};
const props={title:text,scheduledDate:{...text,description:'Ngày Việt Nam YYYY-MM-DD, phải có nguồn từ người dùng'},startTime:{...text,description:'HH:mm'},endTime:{...text,description:'HH:mm'}};
const schema=(properties:Record<string,unknown>,required:string[]=[])=>({type:'object',properties,required,additionalProperties:false});
export const CHAT_TOOLS:FunctionDeclaration[]=[
  {name:'list_tasks',description:'Tìm công việc đang hoạt động của người dùng. Kết quả chỉ một trang, không suy tổng số từ số item. Ngày theo Việt Nam.',parametersJsonSchema:schema({q:text,dateFrom:text,dateTo:text,progress:{type:'string',enum:['TODO','IN_PROGRESS','DONE']},overdue:{type:'boolean'},page:{type:'integer'}})},
  {name:'get_task',description:'Đọc một công việc của người dùng bằng id từ kết quả đã tìm.',parametersJsonSchema:schema({taskId:text},['taskId'])},
  {name:'get_task_summary',description:'Đếm công việc đúng điều kiện trên toàn dữ liệu, không giới hạn trang.',parametersJsonSchema:schema({q:text,dateFrom:text,dateTo:text,progress:{type:'string',enum:['TODO','IN_PROGRESS','DONE']},overdue:{type:'boolean'}})},
  {name:'search_notes',description:'Tìm ghi chú cá nhân theo từ khóa. Nội dung có giới hạn, báo nếu bị cắt.',parametersJsonSchema:schema({q:text,page:{type:'integer'}})},
  {name:'get_note',description:'Đọc ghi chú theo id, chỉ trong tài khoản hiện tại.',parametersJsonSchema:schema({noteId:text},['noteId'])},
  {name:'propose_task_create',description:'Chuẩn bị đề xuất tạo MỘT task TODO; không ghi task. Cần hỏi người dùng khi thiếu ngày, giờ kết thúc. Chờ nút xác nhận.',parametersJsonSchema:schema(props,Object.keys(props))},
  {name:'propose_task_update',description:'Đề xuất sửa MỘT lần xuất hiện của task, không ghi task. Nếu trùng tên hãy hỏi/chọn đúng id. Không tự xác nhận.',parametersJsonSchema:schema({taskId:text,...props,progress:{type:'string',enum:['TODO','IN_PROGRESS','DONE']}},['taskId'])},
  {name:'propose_note_create',description:'Đề xuất tạo MỘT ghi chú mới (từ phân tích ảnh/tệp hoặc tóm tắt theo yêu cầu); không tự ghi DB. Chờ nút xác nhận.',parametersJsonSchema:schema({title:{...text,description:'Tiêu đề ghi chú ngắn gọn, 1-200 ký tự'},content:{...text,description:'Nội dung ghi chú dạng văn bản rõ ràng (có thể nhiều dòng)'},startsAt:{...text,description:'Ngày YYYY-MM-DD hoặc ISO timestamp, mặc định hôm nay'}},['title','content'])},
];
export interface Proposal {kind:'CREATE_TASK'|'UPDATE_TASK'|'CREATE_NOTE';args:Record<string,unknown>}
export interface ToolResult {data:unknown;sources:ChatSource[];proposal?:Proposal}
function boundedString(value:unknown,max=200):string|undefined {
  if(value===undefined) return undefined;
  if(typeof value!=='string'||value.length>max)throw new ValidationAppException('Chuỗi tìm kiếm không hợp lệ.');
  return value.trim();
}
function page(value:unknown):number {
  if(value===undefined)return 1;
  if(typeof value!=='number'||!Number.isInteger(value)||value<1||value>1000)throw new ValidationAppException('Trang không hợp lệ.');
  return value;
}
function progress(value:unknown):TaskProgress|undefined {
  if(value===undefined)return undefined;
  if(value!=='TODO'&&value!=='IN_PROGRESS'&&value!=='DONE')throw new ValidationAppException('Tiến độ không hợp lệ.');
  return value;
}
function filter(args:Record<string,unknown>):ChatTaskFilter {
  onlyFields(args,['q','dateFrom','dateTo','progress','overdue','page']);
  if(args.overdue!==undefined&&typeof args.overdue!=='boolean')throw new ValidationAppException('overdue không hợp lệ.');
  const result={q:boundedString(args.q),dateFrom:args.dateFrom===undefined?undefined:validateChatDate(args.dateFrom),dateTo:args.dateTo===undefined?undefined:validateChatDate(args.dateTo),progress:progress(args.progress),overdue:args.overdue as boolean|undefined,page:page(args.page)};
  if(result.dateFrom&&result.dateTo&&result.dateFrom>result.dateTo)throw new ValidationAppException('Khoảng ngày không hợp lệ.');
  return result;
}
function noteText(body:string) {
  const clean=body.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu,'').replace(/<[^>]*>/gu,' ').replace(/&nbsp;/giu,' ').replace(/&amp;/giu,'&').replace(/\s+/gu,' ').trim();
  return {body:clean.slice(0,8000),truncated:clean.length>8000};
}
function escapeHtml(value:string):string {
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
function formatNoteHtml(content:string):string {
  const lines=content.replace(/\r\n?/gu,'\n').split('\n').map(l=>l.trimEnd());
  const html=lines.map(line=>line.trim()?`<p>${escapeHtml(line)}</p>`:'').filter(Boolean).join('');
  return html||'<p></p>';
}
function normalizeNoteStartsAt(raw:unknown,now:Date):string {
  if(raw===undefined)return now.toISOString();
  if(typeof raw!=='string')throw new ValidationAppException('Ngày ghi chú không hợp lệ.');
  if(/^\d{4}-\d{2}-\d{2}$/u.test(raw))return new Date(`${validateChatDate(raw)}T00:00:00+07:00`).toISOString();
  const parsed=new Date(raw);
  if(Number.isNaN(parsed.getTime()))throw new ValidationAppException('Ngày ghi chú phải hợp lệ.');
  return parsed.toISOString();
}
export class ChatTools {
  private readonly notes:NotesService;
  private readonly tasks:TasksService;
  private readonly reads:ChatReadRepository;
  constructor(pool:Pool) {
    const notes=new NotesRepository(pool);
    this.notes=new NotesService(notes);
    this.tasks=new TasksService(new TasksRepository(pool),notes);
    this.reads=new ChatReadRepository(pool);
  }
  async execute(owner:string,name:string,args:Record<string,unknown>,now:Date):Promise<ToolResult> {
    if(name==='list_tasks') {
      const data=await this.reads.tasks(owner,filter(args),now);
      return {data,sources:data.items.map(t=>({type:'task',id:t.id,title:t.title}))};
    }
    if(name==='get_task_summary')return {data:await this.reads.summary(owner,filter(args),now),sources:[]};
    if(name==='get_task') {
      onlyFields(args,['taskId']);
      const t=await this.tasks.getTask(owner,validateUuid(args.taskId),now);
      return {data:{id:t.id,title:t.title,scheduledDate:t.scheduledDate,startTime:t.startTime,endTime:t.endTime,progress:t.progress,displayStatus:t.displayStatus,lateDays:t.lateDays},sources:[{type:'task',id:t.id,title:t.title}]};
    }
    if(name==='search_notes') {
      onlyFields(args,['q','page']);
      const result=await this.notes.listNotes(owner,page(args.page),10,{q:boundedString(args.q)});
      const items=result.items.map(n=>({id:n.id,title:n.title,...noteText(n.body)}));
      return {data:{items,totalItems:result.totalItems,page:result.page,pageSize:10},sources:items.map(n=>({type:'note',id:n.id,title:n.title}))};
    }
    if(name==='get_note') {
      onlyFields(args,['noteId']);
      const n=await this.notes.getNote(owner,validateUuid(args.noteId));
      return {data:{id:n.id,title:n.title,...noteText(n.body)},sources:[{type:'note',id:n.id,title:n.title}]};
    }
    if(name==='propose_task_create'||name==='propose_task_update') {
      const create=name==='propose_task_create';
      onlyFields(args,create?Object.keys(props):['taskId',...Object.keys(props),'progress']);
      if(args.title!==undefined&&(typeof args.title!=='string'||!args.title.trim()||args.title.length>500))throw new ValidationAppException('Tiêu đề công việc phải có 1-500 ký tự.');
      if(args.scheduledDate!==undefined)validateChatDate(args.scheduledDate);
      progress(args.progress);
      if(create) {
        if(typeof args.title!=='string'||typeof args.scheduledDate!=='string'||typeof args.startTime!=='string'||typeof args.endTime!=='string')throw new ValidationAppException('Cần tiêu đề, ngày và giờ bắt đầu/kết thúc trước khi đề xuất.');
        validateSameDaySlot(args.startTime,args.endTime);
      } else {
        const t=await this.tasks.getTask(owner,validateUuid(args.taskId),now);
        if(Object.keys(args).length<2)throw new ValidationAppException('Chưa có nội dung cần sửa.');
        if(args.startTime!==undefined&&typeof args.startTime!=='string'||args.endTime!==undefined&&typeof args.endTime!=='string')throw new ValidationAppException('Giờ phải có định dạng HH:mm.');
        validateSameDaySlot((args.startTime as string|undefined)??t.startTime,(args.endTime as string|undefined)??t.endTime);
      }
      const proposal:Proposal={kind:create?'CREATE_TASK':'UPDATE_TASK',args};
      return {data:{preview:args,pendingConfirmation:true,warning:'Đây là bản nháp, công việc chưa được tạo/sửa.'},sources:[],proposal};
    }
    if(name==='propose_note_create') {
      onlyFields(args,['title','content','startsAt']);
      if(typeof args.title!=='string'||!args.title.trim()||args.title.includes('\u0000')||Array.from(args.title.trim()).length>200) {
        throw new ValidationAppException('Tiêu đề ghi chú phải có 1-200 ký tự.');
      }
      if(typeof args.content!=='string'||!args.content.trim()||args.content.includes('\u0000')||Array.from(args.content).length>50_000) {
        throw new ValidationAppException('Nội dung ghi chú phải có 1-50.000 ký tự.');
      }
      const title=args.title.trim();
      const body=formatNoteHtml(args.content.trim());
      const startsAt=normalizeNoteStartsAt(args.startsAt,now);
      const noteArgs={title,body,startsAt};
      return {
        data:{preview:{title,content:args.content.trim(),startsAt},pendingConfirmation:true,warning:'Đây là bản nháp, ghi chú chưa được lưu.'},
        sources:[],
        proposal:{kind:'CREATE_NOTE',args:noteArgs},
      };
    }
    throw new ValidationAppException('Công cụ này không thuộc phạm vi trợ lý.');
  }
}
