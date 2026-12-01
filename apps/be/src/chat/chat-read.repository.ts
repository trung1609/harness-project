import type { Pool, QueryResultRow } from 'pg';
import { computeTaskStatus, type TaskProgress } from '../tasks/task-status.js';

export interface ChatTaskFilter {q?:string;dateFrom?:string;dateTo?:string;progress?:TaskProgress;overdue?:boolean;page?:number}
export class ChatReadRepository {
  constructor(private readonly pool:Pool){}
  private query<Row extends QueryResultRow>(text:string,values:unknown[]) {
    const config={text,values,query_timeout:3000};
    return this.pool.query<Row>(config);
  }
  private filter(owner:string,filters:ChatTaskFilter,now:Date) {
    const conditions=['owner_id=$1','deleted_at IS NULL'];
    const values:unknown[]=[owner];
    const add=(sql:string,value:unknown)=>{values.push(value);conditions.push(sql.replace('?',`$${values.length}`));};
    if(filters.q) add('title ILIKE ?',`%${filters.q}%`);
    if(filters.dateFrom) add('scheduled_date >= ?::date',filters.dateFrom);
    if(filters.dateTo) add('scheduled_date <= ?::date',filters.dateTo);
    if(filters.progress) add('progress = ?',filters.progress);
    if(filters.overdue) {add('scheduled_date < ?::date',vietnamDate(now));conditions.push("progress <> 'DONE'");}
    return {where:conditions.join(' AND '),values};
  }
  async tasks(owner:string,filters:ChatTaskFilter,now:Date) {
    const {where,values}=this.filter(owner,filters,now);
    const count=await this.query<{total:string}>(`SELECT COUNT(*)::text AS total FROM tasks WHERE ${where}`,values);
    const result=await this.query<{id:string;title:string;scheduledDate:string;startTime:string;endTime:string;progress:TaskProgress;completedAt:Date|null;seriesId:string|null}>(`SELECT id,title,TO_CHAR(scheduled_date,'YYYY-MM-DD') AS "scheduledDate",start_time::text AS "startTime",end_time::text AS "endTime",progress,completed_at AS "completedAt",series_id AS "seriesId" FROM tasks WHERE ${where} ORDER BY scheduled_date,start_time,id LIMIT 10 OFFSET $${values.length+1}`,[...values,((filters.page??1)-1)*10]);
    return {items:result.rows.map(t=>({...t,...computeTaskStatus(t,now)})),totalItems:Number(count.rows[0].total),page:filters.page??1,pageSize:10};
  }
  async summary(owner:string,filters:ChatTaskFilter,now:Date) {
    const {where,values}=this.filter(owner,filters,now);
    const result=await this.query<{progress:TaskProgress;count:string}>(`SELECT progress,COUNT(*)::text AS count FROM tasks WHERE ${where} GROUP BY progress`,values);
    const counts={TODO:0,IN_PROGRESS:0,DONE:0};
    for(const row of result.rows) counts[row.progress]=Number(row.count);
    return {counts,total:counts.TODO+counts.IN_PROGRESS+counts.DONE,filters,date:vietnamDate(now)};
  }
}
export function vietnamDate(now=new Date()):string {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
