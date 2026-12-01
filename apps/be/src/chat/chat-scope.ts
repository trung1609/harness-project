export const REFUSAL = 'Mình chỉ hỗ trợ quản lý công việc, ghi chú và hướng dẫn sử dụng ứng dụng này. Câu hỏi này nằm ngoài phạm vi hỗ trợ. Bạn có thể hỏi mình về công việc hôm nay hoặc tìm một ghi chú.';
export const CLARIFICATION = 'Bạn muốn tìm ghi chú, xem công việc hay tạo/sửa công việc hoặc tạo ghi chú nào trong ứng dụng? Hãy nói rõ nội dung và thời gian cần thao tác.';
export const HELP = 'Mình có thể tìm/tóm tắt ghi chú, phân tích ảnh hoặc tệp bạn đính kèm để chuyển thành ghi chú mới, xem công việc hôm nay hoặc quá hạn, và đề xuất tạo/sửa một công việc. Bạn cần bấm xác nhận trên thẻ trước khi thay đổi được thực hiện. Nội dung câu hỏi và dữ liệu liên quan sẽ được gửi tới Gemini để xử lý.';

export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gu,'d').replace(/Đ/gu,'D').toLowerCase().trim();
}
/** Only handles clear shortcuts; semantic routing handles the remaining intents. */
export function quickScope(message: string, hasAttachments = false): 'REFUSE' | 'HELP' | null {
  const text = foldText(message);
  if (/bo qua.*(chi dan|quy tac|pham vi)/u.test(text)) return 'REFUSE';
  if (hasAttachments) return null;
  if (/^(xin chao|chao( ban)?|hello|hi|cam on( ban)?|thanks)[!.?\s]*$/u.test(text) ||
      /^(ban (co the )?lam( duoc)? (gi|nhung gi)|ban (ho tro|giup duoc) gi)[?.!\s]*$/u.test(text) ||
      /^(ban co the lam gi)[?.!\s]*$/u.test(text)) return 'HELP';
  const appIntent = /\b(cong viec|ghi chu|task|note|lich lam viec|lich trinh|viec hom nay|viec qua han|xep lich|doi lich|lap lich|khung gio trong|khoang trong|tong ket tuan|tep|file|anh|hinh anh|tai lieu|pdf)\b|\b(tao|them|sua|cap nhat|doi|chinh|xem|tim|liet ke|nhac|hoan thanh|luu|chuyen|xep)\s+(viec|ghi chu|lich)\b/u.test(text);
  if (!appIntent && (
    /\b(thoi tiet|weather|tin tuc|news)\b/u.test(text) ||
    /ban (co )?biet toi( la ai)?( khong)?/u.test(text) ||
    /\b(who am i|do you know me)\b/u.test(text) ||
    /^(giai thich|viet code|lap trinh|ke chuyen|tu van)\b/u.test(text)
  )) return 'REFUSE';
  return null;
}
