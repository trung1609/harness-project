export interface NoteTemplate {
  id: string;
  label: string;
  description: string;
  title: string;
  body: string;
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: 'daily-plan',
    label: 'Kế hoạch ngày',
    description: 'Mục tiêu ưu tiên, khung giờ tập trung và ghi chú cuối ngày',
    title: 'Kế hoạch ngày hôm nay',
    body: '<h2>Mục tiêu ưu tiên</h2><ul><li>Việc quan trọng nhất #1</li><li>Việc quan trọng nhất #2</li></ul><h2>Lịch trình &amp; ghi chú</h2><p>Ghi lại các điểm cần lưu ý trong ngày...</p><h2>Tổng kết cuối ngày</h2><p>Điều đã hoàn thành tốt và điều cần cải thiện:</p>',
  },
  {
    id: 'meeting-notes',
    label: 'Ghi chú cuộc họp',
    description: 'Nội dung trao đổi, quyết định chốt và đầu việc tiếp theo',
    title: 'Biên bản cuộc họp',
    body: '<h2>Thông tin chung</h2><p>Thời gian &amp; chủ đề:</p><h2>Nội dung chính</h2><ul><li>Điểm thảo luận 1</li><li>Điểm thảo luận 2</li></ul><h2>Quyết định &amp; hành động tiếp theo</h2><ul><li>Đầu việc cần làm sau cuộc họp</li></ul>',
  },
  {
    id: 'weekly-review',
    label: 'Tổng kết tuần',
    description: 'Nhìn lại kết quả đạt được và định hướng tuần mới',
    title: 'Tổng kết tuần',
    body: '<h2>Thành tựu nổi bật</h2><ul><li>Hoàn thành mục tiêu chính</li></ul><h2>Bài học &amp; trở ngại</h2><p>Những việc chưa xong hoặc bị trễ hạn và lý do:</p><h2>Ưu tiên tuần tới</h2><ul><li>Mục tiêu trọng tâm tuần sau</li></ul>',
  },
];
