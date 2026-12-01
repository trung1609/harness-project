# Cấu hình và kiểm chứng chatbot Gemini

Chatbot hỗ trợ dữ liệu công việc/ghi chú của tài khoản đang đăng nhập. Tạo/sửa task phải được xác nhận trên thẻ; câu chat “đồng ý” không thực hiện thay đổi. Câu hỏi kiến thức ngoài ứng dụng bị từ chối lịch sự.

## Bật ở môi trường phát triển

1. Từ gốc repo chạy `npm ci` (PowerShell có thể dùng `npm.cmd ci`).
2. Trong `apps/be/.env`, giữ cấu hình PostgreSQL, Redis và session đang dùng của ứng dụng. Bổ sung `CHAT_ENABLED=true`, `GEMINI_API_KEY` và `GEMINI_MODEL`. Đặt key thực trực tiếp ở máy hoặc cấu hình backend hosting; không đưa vào Git, frontend hay nội dung chat.
3. Chọn tên model có quyền sử dụng trong tài khoản Gemini và hỗ trợ function calling; không dùng tên model mẫu nếu chưa xác minh. SDK được nối qua `GeminiAdapter`, không qua trình duyệt.
4. Build backend: `npm run build --workspace apps/be`.
5. Kiểm tra đúng database/môi trường định sử dụng trước khi chạy `npm run db:migrate --workspace apps/be`. Migration `012_chat_actions.sql` bổ sung bảng đề xuất xác nhận; không cần chuyển dữ liệu task/notes hiện tại.
6. Khởi động `npm run dev:api` và `npm run dev:web` trong hai terminal. Đăng nhập, mở workspace và bấm Trợ lý.

Khi chưa có key/model, câu hỏi cần Gemini trả lỗi có kiểm soát. Hai ví dụ từ chối rõ và phần giới thiệu không cần model. `CHAT_ENABLED=false` tắt các endpoint chat, còn task/notes hoạt động theo luồng cũ.

## Kiểm tra bằng dữ liệu giả

- Hỏi “Hôm nay thời tiết như nào?” và “Bạn có biết tôi không?”: từ chối, không có nguồn hay đề xuất.
- Tạo note thử có từ thời tiết, rồi hỏi tìm note đó: đây là yêu cầu trong ứng dụng, không bị chặn chỉ vì từ khóa.
- Hỏi công việc hôm nay: kiểm nguồn và ngày Việt Nam; tổng số phải đến từ công cụ tổng hợp.
- Yêu cầu tạo một task có ngày/giờ đầy đủ: trước khi xác nhận, kiểm danh sách chưa có task mới; bấm Hủy thì vẫn không có.
- Gửi lại và xác nhận: task xuất hiện. Bấm lại hoặc retry cùng actionId trả kết quả đã lưu, không tạo trùng.
- Đề xuất sửa task, sửa task bằng giao diện thường trước khi xác nhận: chatbot phải báo đề xuất đã cũ.
- Dùng tài khoản B để thử id note, task, hội thoại, action của A: không trả nội dung hay thực hiện thay đổi.

## Bộ kiểm tra tự động

Build trước các test import `dist`. `npm run test:chat:unit --workspace apps/be` chạy scope và provider giả/lặp HTTP local, không gọi Gemini thật. `npm run test:chat --workspace apps/be` cần DATABASE_URL và REDIS_URL **dùng riêng cho test**, có quyền migration và tạo/xóa dữ liệu giả.

Các test HTTP tích hợp tự cấp dữ liệu tài khoản thử. Không trỏ chúng vào production hoặc database cá nhân đang dùng. `npm test` mặc định không thay thế mọi script tích hợp; chạy thêm bộ chat và task/note phù hợp.

## Dữ liệu và vận hành

Khi hỏi dữ liệu, nội dung câu hỏi, phần lịch sử còn liên quan và dữ liệu đọc từ task/note có thể được gửi Gemini. Conversation ở Redis có TTL 24 giờ, giới hạn lịch sử 20 tin/20.000 ký tự. Kết quả tin nhắn theo clientMessageId có TTL 24 giờ để replay retry. Action chờ xác nhận có hạn 10 phút; bản ghi hành động được dọn theo lô sau 7 ngày.

Log chỉ loại thao tác, requestId, mã kết quả và latency; không log toàn bộ note/prompt/key. Xem mã CHAT_NOT_CONFIGURED, CHAT_PROVIDER_UNAVAILABLE, CHAT_RATE_LIMITED và CHAT_BUSY để chẩn đoán cấu hình/quota/timeout. Với lỗi model, người dùng vẫn đọc/sửa dữ liệu theo UI thường.

## Phát hành và quay lại

Áp dụng migration trước khi bật chatbot. Cấp key/model ở backend, bắt đầu với dữ liệu giả trên staging và kiểm live Gemini riêng. Giữ frontend/backend tương thích cùng hợp đồng trong OpenAPI.

Khi cần dừng chat, tắt CHAT_ENABLED ở backend và khởi động/deploy lại theo topology hiện có. Các đề xuất chưa xác nhận không làm thay đổi task. Tắt tính năng không hoàn tác task đã được người dùng xác nhận; xử lý những task đó qua luồng chỉnh sửa hiện có. Không drop bảng hoặc rollback dữ liệu tự động.

## Giới hạn bằng chứng

Kiểm thử provider giả và server HTTP local chứng minh cách code xử lý hợp đồng/lỗi trong các kịch bản đã chạy. Chúng không chứng minh chất lượng phân loại và câu trả lời của Gemini thật. Trước khi phát hành cần chạy bộ câu hỏi phạm vi với model/key thực, kiểm quota/latency và ghi kết quả live riêng. Việc deploy hoặc vận hành production không được suy ra từ local test.
