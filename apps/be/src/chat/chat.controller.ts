import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ServiceUnavailableAppException } from '../common/exceptions/domain-exceptions.js';
import { AuthGuard,CsrfGuard,Roles,RolesGuard,type AuthenticatedRequest } from '../security/guards.js';
import { ChatService } from './chat.service.js';
import { onlyFields, validateObject } from './chat-validation.js';

@Controller('chat')
@UseGuards(AuthGuard,CsrfGuard,RolesGuard)
@Roles('USER','ADMIN')
export class ChatController {
  constructor(private readonly chat:ChatService){}
  private enabled() {
    if(process.env.CHAT_ENABLED!=='true')throw new ServiceUnavailableAppException('Trợ lý chưa được bật trong ứng dụng.','CHAT_DISABLED');
  }
  private empty(body:unknown) {onlyFields(validateObject(body??{}),[]);}
  @Post('conversations')
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req:AuthenticatedRequest,@Body() body:unknown) {
    this.enabled();this.empty(body);
    return this.chat.createConversation(req.auth!.account.id);
  }
  @Get('conversations/:id')
  get(@Req() req:AuthenticatedRequest,@Param('id') id:string) {
    this.enabled();return this.chat.getConversation(req.auth!.account.id,id);
  }
  @Post('conversations/:id/messages')
  @HttpCode(HttpStatus.OK)
  message(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown) {
    this.enabled();return this.chat.sendMessage(req.auth!.account.id,id,body);
  }
  @Post('actions/:id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown) {
    this.enabled();this.empty(body);return this.chat.confirm(req.auth!.account.id,id);
  }
  @Post('actions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown) {
    this.enabled();this.empty(body);return this.chat.cancel(req.auth!.account.id,id);
  }
}
