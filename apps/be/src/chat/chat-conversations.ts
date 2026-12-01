import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { ConflictAppException, NotFoundAppException, TooManyRequestsAppException } from '../common/exceptions/domain-exceptions.js';
import type { ChatAttachmentMeta, ChatMessage, ChatReply, Conversation } from './chat.types.js';

const TTL=86_400;
const unlock="if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) end return 0";
export class ChatConversations {
  constructor(private readonly redis: Redis) {}
  private key(owner:string,id:string) {return `chat:v1:${owner}:conversation:${id}`;}
  async rate(owner:string,kind='message',limit=10):Promise<void> {
    const key=`chat:v1:rate:${owner}:${kind}:${Math.floor(Date.now()/60_000)}`;
    const result=await this.redis.multi().incr(key).expire(key,120).exec();
    if (!result || result.some(r=>r[0])) throw new Error('Redis rate limit unavailable');
    if (Number(result[0][1])>limit) throw new TooManyRequestsAppException('Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau.','CHAT_RATE_LIMITED');
  }
  async create(ownerId:string):Promise<{id:string}> {
    await this.rate(ownerId,'conversation');
    const id=randomUUID();
    await this.redis.set(this.key(ownerId,id),JSON.stringify({id,ownerId,messages:[]}), 'EX',TTL);
    return {id};
  }
  async get(ownerId:string,id:string):Promise<Conversation> {
    const raw=await this.redis.get(this.key(ownerId,id));
    if (!raw) throw new NotFoundAppException('Cuộc trò chuyện không tồn tại hoặc đã hết hạn.','CHAT_NOT_FOUND');
    return JSON.parse(raw) as Conversation;
  }
  async cached(owner:string,id:string,clientId:string,message:string,digest=''):Promise<ChatReply|undefined> {
    const raw=await this.redis.get(`${this.key(owner,id)}:reply:${clientId}`);
    if (!raw) return undefined;
    const cached=JSON.parse(raw) as {message:string;digest?:string;reply:ChatReply};
    if (cached.message!==message||(cached.digest??'')!==digest) throw new ConflictAppException('Mã tin nhắn đã được dùng cho nội dung khác.','CHAT_MESSAGE_CONFLICT');
    return cached.reply;
  }
  async save(
    conversation:Conversation,
    input:{message:string;clientMessageId:string;attachments?:ChatAttachmentMeta[];digest?:string},
    reply:ChatReply,
  ):Promise<void> {
    const userMessage:ChatMessage={role:'user',content:input.message,clientMessageId:input.clientMessageId};
    if (input.attachments?.length) userMessage.attachments=input.attachments;
    conversation.messages.push(userMessage,{role:'assistant',content:reply.reply,kind:reply.kind,sources:reply.sources,action:reply.action});
    conversation.messages=conversation.messages.slice(-20);
    while (conversation.messages.length>2 && conversation.messages.reduce((sum,m)=>sum+m.content.length,0)>20_000) conversation.messages.splice(0,2);
    const result=await this.redis.multi()
      .set(this.key(conversation.ownerId,conversation.id),JSON.stringify(conversation),'EX',TTL)
      .set(`${this.key(conversation.ownerId,conversation.id)}:reply:${input.clientMessageId}`,JSON.stringify({message:input.message,digest:input.digest??'',reply}),'EX',TTL).exec();
    if (!result || result.some(r=>r[0])) throw new Error('Redis save unavailable');
  }
  relevantHistory(messages:ChatMessage[]):ChatMessage[] {
    const result:ChatMessage[]=[];
    for(let i=0;i<messages.length-1;i+=2) {
      if (messages[i+1]?.kind==='REFUSAL') continue;
      const attached=messages[i].attachments?.length
        ? `\n[Đã đính kèm: ${messages[i].attachments!.map(a=>`${a.name} (${a.mimeType})`).join(', ')}]`
        : '';
      result.push({role:'user',content:`${messages[i].content}${attached}`},{role:'assistant',content:messages[i+1].content});
    }
    return result;
  }
  async locked<T>(owner:string,id:string,work:()=>Promise<T>):Promise<T> {
    const key=`${this.key(owner,id)}:lock`; const token=randomUUID();
    if (!await this.redis.set(key,token,'PX',35_000,'NX')) throw new ConflictAppException('Trợ lý đang xử lý tin nhắn trước. Vui lòng chờ.','CHAT_BUSY');
    const heartbeat=setInterval(()=>{void this.redis.eval("if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],35000) end return 0",1,key,token).catch(()=>{});},10_000);
    heartbeat.unref();
    try {return await work();}
    finally {clearInterval(heartbeat);await this.redis.eval(unlock,1,key,token).catch(()=>{});}
  }
}
