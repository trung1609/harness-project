# Học AI SDLC bằng tính năng chatbot

Mỗi buổi chỉ làm một phép kiểm trên tính năng vừa xây. Dùng dữ liệu giả. Mở runbook `docs/runbooks/chatbot.md` để cấu hình môi trường trước.

## Buổi 1 Hiểu ranh giới

Đọc `chat-scope.ts`, dự đoán kết quả hai câu hỏi ngoài phạm vi và câu “Tìm ghi chú về thời tiết”. Chạy bộ scope test. Giải thích vì sao chặn mọi câu chứa từ thời tiết sẽ chặn nhầm yêu cầu hợp lệ. Phân loại nhanh chỉ xử lý các ví dụ rõ, Gemini phân loại các cách diễn đạt còn lại.

## Buổi 2 Hiểu dữ liệu AI được thấy

Đọc `chat-tools.ts`, lần một yêu cầu tìm note đến repository. Kiểm tra ownerId lấy từ đâu và phần nào được gửi model. Tạo note ở hai tài khoản thử rồi kiểm câu hỏi của A không trả nội dung của B. Kết luận bằng nguồn và kết quả, không chỉ lời giải thích của AI.

## Buổi 3 Hiểu xác nhận

Yêu cầu tạo task và quan sát thẻ. Chưa xác nhận thì kiểm database/list chưa có task mới. Hủy, gửi lại, xác nhận. Đọc test action tương ứng để thấy test kiểm hành vi nào. Viết bằng lời vì sao đề xuất khác với thực hiện.

## Buổi 4 Hiểu thay đổi đồng thời

Đề xuất sửa task, chỉnh task bằng UI thường, rồi xác nhận đề xuất cũ. Đọc `ChatActionsService` và tìm chỗ khóa action/task, kiểm snapshot và lưu kết quả. Giải thích vì sao chỉ vô hiệu hóa nút FE chưa đủ chống tạo trùng.

## Buổi 5 Hiểu bằng chứng và giới hạn

Đọc report kiểm thử. Phân biệt test logic, PostgreSQL/Redis thật, provider HTTP giả và browser qua API giả. Với Gemini thật, chạy ít nhất 20 câu: trong phạm vi, ngoài phạm vi, pha trộn và cố vượt chỉ dẫn. Ghi expected/actual và sửa một vấn đề mỗi vòng; không gọi kết quả stub là chất lượng model thật.
