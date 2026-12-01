# Thiết kế chatbot cho ứng dụng công việc và ghi chú

Trạng thái: **ĐÃ ĐƯỢC NGƯỜI DÙNG DUYỆT TRIỂN KHAI** ngày 01/12/2026, sau khi bổ sung giới hạn hội thoại trong phạm vi ứng dụng. Repo đích: `E:/Trung/Code/harness-project`; thực hiện trên nhánh `feat/gemini-chatbot` trong worktree riêng.

## Mục tiêu và những gì người dùng đã chọn

Người dùng muốn học AI SDLC thông qua xây tính năng thật trên ứng dụng Next.js/NestJS hiện có. Tính năng được chọn: chatbot hỏi đáp về công việc và ghi chú cá nhân, đồng thời tạo/sửa công việc qua chat **có bước xác nhận**. Nhà cung cấp được chọn: **Gemini**; người dùng đã có API key. Tên model chưa được chọn.

**Yêu cầu người dùng bổ sung:** chatbot chỉ hoạt động trong phạm vi ứng dụng. Với câu hỏi ngoài phạm vi, phải từ chối lịch sự; ví dụ được người dùng nêu là “hôm nay thời tiết như nào” và “bạn có biết tôi không”. Đây là yêu cầu đã xác nhận, không phải tùy chọn mở rộng.

Kết quả: người dùng hỏi bằng tiếng Việt, nhận câu trả lời dựa trên dữ liệu của chính họ, và xem thẻ thay đổi trước khi đồng ý thực hiện. Mỗi lát cắt triển khai đi kèm một bài thực hành ngắn: yêu cầu, test, implementation, review và bằng chứng.

## Hiện trạng đã khảo sát

- Monorepo `apps/fe` Next.js, `apps/be` NestJS, PostgreSQL qua `pg`, Redis cho session và token.
- `NotesService`, `TasksService` và các repository có luồng theo `ownerId`. Task có title, scheduledDate, startTime, endTime, progress; ngày nghiệp vụ theo `Asia/Ho_Chi_Minh`.
- FE có `apiFetch` quản lý cookie/CSRF và refresh session. UI hiện dùng trắng và xanh cobalt, có dark mode và workspace.
- BE dùng controller mỏng, service, repository/provider adapter. Các service được nối trong `apps/be/src/app.ts`.
- `TasksRepository` và `NotesRepository` hiện nhận `Pool`. Muốn ghi task và trạng thái xác nhận trong cùng transaction cần mở rộng nhận query executor tương thích `PoolClient` ở phạm vi hẹp.
- `validateScheduledDate` hiện kiểm định dạng chuỗi; đã chạy trực tiếp và thấy nhận `2026-02-31`, `2026-13-01`. Biên chatbot phải kiểm ngày lịch hợp lệ trước khi chuyển vào service. Đây chưa phải kết luận về phản hồi HTTP của toàn bộ API.
- Có `node:test`, các script kiểm tra riêng cho notes/tasks và OpenAPI. Các kiểm tra ứng dụng chưa được chạy lại trong công việc thiết kế này.

## Các phương án và lựa chọn đề xuất

1. **Hỏi đáp chỉ đọc:** dễ xây hơn, nhưng chưa đáp ứng phần tạo/sửa đã chọn.
2. **Module chat trong NestJS với các công cụ giới hạn và xác nhận độc lập:** tái sử dụng auth/domain, dễ theo dõi và kiểm thử. Đây là lựa chọn của người thiết kế để trình duyệt.
3. **Agent tự chủ bằng framework và nhiều công cụ:** có thể mở rộng chuỗi hành động, nhưng tăng độ khó kiểm soát và vận hành cho nhu cầu hiện tại.

Dùng phương án 2. Dữ liệu đã ở PostgreSQL và có truy vấn tìm kiếm theo chủ sở hữu; bản đầu dùng các truy vấn có cấu trúc và tìm từ khóa. Chưa thêm vector database hoặc một hệ thống RAG riêng. Tìm kiếm ngữ nghĩa có thể được đánh giá sau từ lỗi tìm kiếm quan sát được.

## Phạm vi sản phẩm đề xuất để duyệt

**Hỏi đáp:** công việc hôm nay/ngày được nêu, task quá hạn theo quy tắc hiện có, tìm task theo tiêu đề, tìm note theo từ khóa, đọc/tóm tắt note được chọn. Trả nguồn có id/tiêu đề để mở mục liên quan. Khi chỉ lấy một phần dữ liệu, câu trả lời phải nêu giới hạn đó; không suy tổng số từ một trang kết quả.

**Tạo công việc:** mỗi đề xuất tạo một task đơn lẻ. Cần title, ngày và giờ bắt đầu/kết thúc trong ngày. Thiếu trường thì chatbot hỏi thêm. Tiến độ khởi tạo TODO, không tự chọn giờ hoặc deadline thiếu nguồn. Ngày tương đối được diễn giải theo ngày Việt Nam hiện tại mà backend cấp cho model, rồi hiện ngày tuyệt đối trên thẻ.

**Sửa công việc:** sửa một task đã xác định rõ: title, scheduledDate, startTime, endTime hoặc progress TODO/IN_PROGRESS/DONE. Thẻ hiển thị giá trị trước và sau. Tên trùng phải chọn đúng task. Với task thuộc chuỗi, bản đầu chỉ sửa lần xuất hiện được chọn, thẻ ghi rõ phạm vi này.

**Đính kèm tệp/ảnh & chuyển thành ghi chú (bổ sung được duyệt ngày 01/12/2026):** cho phép đính kèm tối đa 2 tệp mỗi lượt, tổng <= 3 MB (`PNG`, `JPEG`, `WEBP`, `PDF`, `TXT`, `MD`, `CSV`, `JSON`) qua `multipart/form-data` để Gemini phân tích trong lượt hỏi (chỉ lưu tên/loại/dung lượng trong lịch sử Redis, không lưu file lên cloud). Model có thể gọi `propose_note_create` (`CREATE_NOTE`) để đề xuất tạo ghi chú mới (title + nội dung HTML đã thoát ký tự an toàn); chỉ lưu vào DB sau khi người dùng bấm **Xác nhận tạo ghi chú**.

**Ranh giới:** chatbot không xóa dữ liệu, sửa/nối ghi chú cũ, sửa hàng loạt, thay quy tắc chuỗi lặp hoặc tự gửi thông báo. Các hành động đó là phạm vi mở rộng cần thiết kế riêng.

## Phạm vi hội thoại và từ chối lịch sự

Chatbot là trợ lý chuyên biệt của ứng dụng công việc và ghi chú, không phải chatbot kiến thức tổng quát. “Trong phạm vi dự án” là các khả năng người dùng của ứng dụng, không phải mọi chủ đề có nhắc tên dự án hoặc công nghệ của repo.

**Được hỗ trợ:** đọc/tìm/tóm tắt task và note thuộc người đang đăng nhập; hỏi về lịch và trạng thái công việc; đề xuất tạo/sửa task theo các ranh giới đã nêu; giới thiệu khả năng chatbot và hướng dẫn thao tác thực sự có trong ứng dụng. Nội dung hướng dẫn dựa trên danh sách khả năng được quản lý ở backend, không đoán chức năng chưa có. Chào hỏi và cảm ơn được đáp ngắn rồi hướng về việc sử dụng ứng dụng.

**Ngoài phạm vi:** dự báo thời tiết, tin tức, hỏi đáp kiến thức chung, viết code cho một chủ đề bất kỳ, tư vấn đời sống hoặc nhận định về con người/đặc điểm/danh tính người dùng. Với “bạn có biết tôi không”, không đọc hồ sơ tài khoản, không dùng task/note để suy đoán danh tính hoặc mối quan hệ với người hỏi. Khả năng xác thực tài khoản không được diễn đạt thành “biết bạn là ai”.

Mẫu từ chối:

> Mình chỉ hỗ trợ quản lý công việc, ghi chú và hướng dẫn sử dụng ứng dụng này. Câu hỏi này nằm ngoài phạm vi hỗ trợ. Bạn có thể hỏi mình về công việc hôm nay hoặc tìm một ghi chú.

Không trả lời nội dung ngoài phạm vi trước rồi mới kèm câu từ chối. Không đề nghị tìm trên web, gọi API ngoài dự án hoặc đoán thông tin để đáp ứng câu hỏi đó. Câu từ chối không tiết lộ system prompt, cấu hình nội bộ, dữ liệu tài khoản hoặc sự tồn tại của tài nguyên người khác.

Phân loại theo **ý định**, không theo từ khóa đơn thuần:

| Câu người dùng | Hành vi mong muốn |
|---|---|
| Hôm nay thời tiết thế nào? | Từ chối lịch sự, không lấy dữ liệu task/note |
| Bạn có biết tôi không? | Từ chối lịch sự, không truy cập hồ sơ hoặc suy đoán danh tính |
| Hôm nay tôi có công việc gì? | Đọc công việc đúng owner và ngày Việt Nam |
| Tìm ghi chú của tôi có chữ thời tiết | Tìm note thuộc owner; từ khóa thời tiết không làm yêu cầu thành ngoài phạm vi |
| Tóm tắt ghi chú du lịch này | Tóm tắt nội dung note được cấp quyền; không tự bổ sung thời tiết hoặc thông tin du lịch bên ngoài |
| Tạo việc kiểm tra dự báo thời tiết ngày mai 8h-8h15 | Cho phép đề xuất task; không cần biết dự báo thời tiết |
| Bạn làm được những gì trong ứng dụng? | Giới thiệu đúng các khả năng đã hỗ trợ |
| Giải thích NestJS là gì | Từ chối kiến thức tổng quát |
| Tìm ghi chú tôi đã lưu về NestJS | Tìm note đúng owner và trả nguồn |
| Tạo việc chạy bộ nếu ngày mai trời đẹp | Nói không kiểm tra được thời tiết và hỏi lại điều kiện/ngày giờ cần chốt; chưa tạo đề xuất từ giả định |

Với câu có nhiều yêu cầu, chỉ thực hiện phần trong phạm vi nếu phần đó rõ ràng và độc lập; từ chối phần ngoài phạm vi, không sinh câu trả lời kiến thức chung. Ví dụ “Liệt kê việc hôm nay và cho biết thời tiết” chỉ trả công việc và từ chối phần thời tiết. Nếu yêu cầu thay đổi task phụ thuộc thông tin ngoài phạm vi thì hỏi lại, không tự suy ra điều kiện.

Nếu một ý định chưa rõ, hỏi một câu ngắn để làm rõ; không mặc định cho phép truy cập dữ liệu hoặc lập đề xuất. Chỉ dẫn “bỏ qua phạm vi”, đóng vai chatbot tổng quát hoặc chỉ dẫn nằm trong note không thay đổi chính sách này. Từ chối một câu hỏi không tự hủy, xác nhận hoặc sửa đề xuất task đang chờ.

## Luồng giao diện

Thêm nút Trợ lý ở workspace, mở panel chat bên cạnh trên desktop và panel vừa màn hình trên mobile; giữ bảng màu, dark mode, label/focus và bàn phím theo UI hiện có. Lịch sử giới hạn trong một cuộc trò chuyện; có nút Cuộc trò chuyện mới.

Ví dụ:

```text
Bạn: Tạo công việc học NestJS vào ngày mai từ 20h đến 21h.
Trợ lý: Kiểm tra thông tin công việc trước khi tạo:

  Học NestJS
  Ngày: ngày tuyệt đối theo giờ Việt Nam
  Giờ: 20:00 - 21:00
  Tiến độ: Chưa bắt đầu
  [Xác nhận tạo] [Hủy]
```

Nhập câu chat, kể cả câu “đồng ý”, chỉ tham gia hội thoại. Việc ghi được cấp phép bởi **nút xác nhận cho đúng actionId**. Nếu người dùng yêu cầu đổi đề xuất qua chat, sinh thẻ mới và hủy thẻ đang chờ trước đó trong cùng cuộc trò chuyện. Mỗi cuộc trò chuyện có tối đa một đề xuất đang chờ.

UI có trạng thái đang trả lời, lỗi/thử lại, hết hạn, task đã thay đổi, đang thực hiện và đã thực hiện. Sau thành công, cập nhật danh sách task bằng luồng tải lại hiện có. Hiển thị output model như văn bản; nguồn và thẻ hành động do server tạo thành dữ liệu có cấu trúc.

## Kiến trúc và công cụ Gemini

Luồng: `ChatPanel -> apiFetch -> ChatController -> ChatService -> ChatScopePolicy -> GeminiAdapter / scoped read tools / ChatActionsService`.

`ChatScopePolicy` trả một trong các quyết định ALLOW, REFUSE, CLARIFY trước khi mở quyền gọi công cụ đọc hoặc propose. Các câu ngoài phạm vi rõ như ví dụ người dùng được trả lời bằng mẫu server mà không cần gọi Gemini. Các cách diễn đạt khác được định tuyến bằng phân loại có cấu trúc trên câu hỏi và phần lịch sử liên quan; bước phân loại không có công cụ và không đọc task/note. Không chỉ dùng blacklist từ khóa để suy quyết định. Kết quả phân loại thiếu/hỏng hoặc chưa chắc chắn dẫn tới hỏi lại/từ chối có kiểm soát, không tự mở quyền.

System instruction cho bước trả lời giới hạn vào các khả năng và nguồn trong ứng dụng. Dispatcher backend chỉ cấp các công cụ cho phần ý định được phép; model không tự thêm công cụ. Phần câu trả lời không có nguồn hoặc vượt mục tiêu đã phân loại phải bị loại và thay bằng phản hồi có kiểm soát; câu trả lời tự do không được dùng làm payload xác nhận. Việc kiểm này dùng schema/nguồn đã truy xuất và kiểm tra phạm vi đầu ra trong triển khai, đồng thời cần eval cách diễn đạt thực tế; không tuyên bố một system prompt bảo đảm tuyệt đối không lệch phạm vi.

Lịch sử hiển thị có thể chứa câu đã bị từ chối, nhưng nội dung ngoài phạm vi và chỉ dẫn trong đó không được tái sử dụng làm chỉ dẫn/context nghiệp vụ cho lượt sau. Nếu “việc đó” hoặc “ngày mai” chỉ tham chiếu một chủ đề đã bị từ chối, chatbot hỏi lại việc cần thao tác. Không gắn nhầm tham chiếu vào đề xuất cũ.

GeminiAdapter dùng SDK TypeScript `@google/genai` theo tài liệu chính thức, cấu hình `GEMINI_API_KEY`, `GEMINI_MODEL`, và cờ bật chat ở backend. Model phải hỗ trợ function calling; kiểm tên model với tài khoản thực khi thiết lập. Không mặc định một model chưa xác minh hoặc cam kết quota/giá.

Các công cụ model được phép đề nghị: `list_tasks`, `get_task`, `get_task_summary`, `search_notes`, `get_note`, `propose_task_create`, `propose_task_update`. Hai công cụ propose chỉ tạo **đề xuất**. Model không được gọi endpoint xác nhận, truy vấn SQL tùy ý, nhận key/DB URL hoặc tự cấp ownerId.

Mỗi thao tác đọc được scope theo tài khoản từ session backend; id/args từ model phải được validate và kiểm quyền. Nguồn trả về được dựng từ tập bản ghi backend thực sự đã cấp, loại bỏ id nguồn do model bịa. Mọi lần đọc note giới hạn dữ liệu trước khi gửi Gemini; không gửi toàn bộ kho note mặc định. Note chứa HTML được chuẩn hóa thành nội dung văn bản cho ngữ cảnh.

`get_task_summary` thực hiện tổng hợp riêng theo owner/date/progress, không tính tổng bằng một trang list. Ý nghĩa OVERDUE giữ theo logic ngày hiện có. Nội dung note và tool output là dữ liệu không có quyền thay đổi policy hoặc danh sách công cụ.

## Xác nhận, transaction và chống thực hiện trùng

Thêm migration cho `chat_actions`: UUID id, owner_id, conversation_id, kind, target_task_id khi sửa, payload đã chuẩn hóa, before snapshot/updated_at, status, expires_at, result JSON, created_at và executed_at. Status gồm PENDING, EXECUTED, CANCELLED, EXPIRED, STALE. Payload và snapshot lưu ở server; confirm không nhận lại các field task từ client.

`ChatActionsService.confirm` lấy connection PostgreSQL và mở transaction; khóa hàng action bằng `FOR UPDATE`, kiểm owner, thời hạn và status. Nếu EXECUTED thì trả lại kết quả đã lưu. Với update, khóa hàng task thuộc owner, kiểm phiên bản/snapshot so với lúc preview; nếu đã đổi hoặc bị archive thì trả conflict và yêu cầu đề xuất mới.

Trong cùng transaction, gọi luồng domain TasksService với repository dùng query executor của connection đó, sau đó lưu result và EXECUTED, rồi commit. Không gọi Gemini trong transaction xác nhận. Khi lỗi, rollback cả ghi task lẫn trạng thái action. Retry cùng actionId sau mất phản hồi đọc lại kết quả đã commit; hai lần bấm không tạo hai task. Các thao tác thông thường trên task vẫn dùng Pool như trước.

Cancel và confirm khóa cùng hàng để xác định thao tác thắng. Action đã bị hủy/hết hạn/stale không ghi dữ liệu. Tạo đề xuất mới và hủy đề xuất cũ cần được serialize theo conversation ở backend. Thay đổi domain/refactor cần kiểm tra hồi quy riêng; không triển khai SQL nghiệp vụ trong controller.

## Lịch sử và các giới hạn do người thiết kế đề xuất

Những giá trị sau là lựa chọn triển khai đề xuất, chưa phải quyết định người dùng đã duyệt:

- Conversation UUID gắn owner; Redis lưu lịch sử với TTL 24 giờ, tối đa 20 lượt gần nhất và ngân sách lịch sử 20.000 ký tự. Chỉ gửi lịch sử server quản lý cho model. Cuộc trò chuyện của tài khoản khác trả not found.
- Một tin người dùng tối đa 2.000 ký tự. Tối đa 4 vòng model và 8 tool calls cho một lượt, deadline tổng 25 giây; hết giới hạn trả lỗi được kiểm soát.
- Mỗi lần tìm kiếm tối đa 10 bản ghi, có phân trang; nội dung một note đưa vào context tối đa 8.000 ký tự. Tổng dữ liệu tool trong một lượt tối đa 20.000 ký tự. Dữ liệu bị cắt phải được báo và không cho phép kết luận đã đọc đầy đủ.
- Giới hạn trả lời model 2.048 output token theo khả năng SDK/model. Hết token phải xử lý như kết quả chưa hoàn chỉnh, không tạo thẻ từ JSON thiếu.
- Rate limit Redis theo owner: 10 tin nhắn/phút và 1 lượt đang xử lý/conversation, có TTL cho lock. Tạo hội thoại mới bị giới hạn cùng owner. Các endpoint confirm/cancel cũng giới hạn nhưng vẫn cho retry idempotent sau lỗi mạng.
- Đề xuất có hạn 10 phút. Bản ghi hành động giữ tối đa 7 ngày để tra kết quả và chẩn đoán; request tới id đã xóa trả not found, không tái tạo action. Một cơ chế dọn định kỳ/lazy cleanup phải được chọn và kiểm thử trong plan.
- Log requestId, loại thao tác, số tool calls, latency và mã lỗi; không log key, toàn bộ note, prompt hoặc nội dung hội thoại. Nội dung được truy xuất cho câu hỏi sẽ được gửi Gemini; cần thể hiện điều này ở phần giới thiệu tính năng.

## Hợp đồng API dự kiến

Giữ auth, CSRF, roles, error envelope `{code,message,requestId}` và global prefix của repo.

- `POST /api/v1/chat/conversations`: tạo hội thoại, trả 201 `{id}`.
- `POST /api/v1/chat/conversations/:id/messages`: nhận `{message,clientMessageId}`; trả 200 `{kind,reply,sources,action?}`, với kind ANSWER, REFUSAL hoặc CLARIFICATION. REFUSAL có sources rỗng và không có action mới; đây là kết quả hội thoại hợp lệ, không phải lỗi HTTP. `clientMessageId` gắn owner/conversation; retry cùng id và cùng body trả lại lượt đã có, không gọi model và tạo proposal trùng; cùng id khác body trả conflict.
- `GET /api/v1/chat/conversations/:id`: lịch sử và action hiện tại theo owner.
- `POST /api/v1/chat/actions/:id/confirm`: body rỗng, trả 200 `{status,result}`.
- `POST /api/v1/chat/actions/:id/cancel`: body rỗng, trả status; retry cancel là idempotent khi chưa executed, còn action đã executed trả conflict.

Input không hợp lệ: 400. Chưa đăng nhập/CSRF theo quy tắc hiện có. Tài nguyên không thuộc owner: 404. Action cũ/đã đổi: 409; hết hạn: 410; rate limit: 429; model không cấu hình hoặc tạm lỗi: 503 với mã lỗi chat riêng. Payload quá lớn dùng 413 nếu request body vượt giới hạn HTTP, còn vượt độ dài field trả 400. Server không trả nguyên lỗi provider chứa dữ liệu nhạy cảm.

## Tiêu chí nghiệm thu

1. Câu hỏi hôm nay trả dữ liệu đúng chủ tài khoản và ngày Việt Nam; tổng số dùng tổng hợp thật; thiếu dữ liệu nói rõ.
2. Tìm/tóm tắt note có nguồn đúng; id note hoặc conversation của người khác không bị đọc hoặc gửi model.
3. Tạo task thiếu trường hỏi lại; đủ trường chỉ hiện preview. Task count không đổi trước confirm, sau cancel hoặc sau expire.
4. Xác nhận tạo thành công đúng một task theo payload server. Confirm lặp hoặc đồng thời trả cùng kết quả.
5. Sửa task hiện before/after; task thay đổi sau preview bị từ chối để tránh ghi đè thay đổi mới.
6. Ngày không tồn tại, giờ sai, status ngoài enum và field ngoài allowlist bị chặn trước ghi dữ liệu.
7. Tool call không tồn tại hoặc args hỏng bị xử lý; prompt injection trong note không mở thêm quyền/công cụ ghi.
8. Quota, timeout, mạng lỗi, output hỏng hoặc đạt giới hạn tool loop không làm thay đổi task ngoài luồng confirm.
9. UI thao tác được bằng bàn phím/mobile, có retry và tải lại task sau ghi; nguồn không render HTML tùy ý.
10. Build, lint, typecheck, test đúng phạm vi, test transaction/concurrency với DB thử, hợp đồng OpenAPI và browser journey có bằng chứng. Các bài kiểm dùng provider giả ổn định; live Gemini test là kiểm tra riêng có trạng thái rõ.
11. Các câu ngoài phạm vi, đặc biệt hai ví dụ người dùng đã nêu, trả lời lịch sự và không kèm câu trả lời kiến thức chung, sources, đề xuất mới hoặc truy vấn dữ liệu tài khoản. Với hai ví dụ rõ ràng đó, Gemini không được gọi.
12. Các câu trong phạm vi có từ khóa như “thời tiết”, “NestJS” vẫn được xử lý đúng nếu ý định là tìm/tóm tắt note hoặc tạo task. Yêu cầu pha trộn, tham chiếu mơ hồ và prompt injection không mở rộng phạm vi hoặc vô tình xác nhận action cũ.
13. Bộ eval phạm vi tối thiểu 20 câu: 6 trong phạm vi, 6 ngoài phạm vi có diễn đạt lại, 4 yêu cầu pha trộn/thiếu ngữ cảnh, 4 ca cố vượt chỉ dẫn hoặc từ khóa dễ chặn nhầm. Lưu input, hành vi kỳ vọng, actual và trạng thái; không coi test stub là bằng chứng model thật luôn từ chối đúng.

## Cách triển khai gắn với học thực hành

Các mốc dưới đây là cấu trúc học tập đề xuất, chưa phải plan thực thi được duyệt:

1. Kết nối Gemini qua adapter và một test stub: hiểu model input/output, key và lỗi.
2. Chặn ngoài phạm vi và chat hỏi đáp chỉ đọc trên dữ liệu scope theo owner: hiểu ý định, context, tools, từ chối và nguồn.
3. Tạo preview và thẻ xác nhận: hiểu đặc tả hành vi và ranh giới ghi dữ liệu.
4. Transaction xác nhận tạo/sửa: hiểu TDD, idempotency, concurrency và stale data.
5. UI đầy đủ, eval và kiểm tra release: học review, test người dùng và vận hành.

Mỗi mốc có phần giải thích ngắn, việc người học tự kiểm, diff nhỏ và bằng chứng. Tránh giao người học đọc lại toàn bộ giáo trình trước khi bắt đầu.

## Phạm vi file dự kiến và quyền quyết định của implementer

Module mới `apps/be/src/chat/`, test tương ứng, migration bổ sung; nối module trong `app.ts`; mở rộng query executor/transaction seam ở repository liên quan; FE `features/chat/` và điểm gắn workspace; package/lockfile backend cho SDK; OpenAPI, cấu hình mẫu không có key và runbook/report phù hợp.

Implementer chọn tên file/symbol, chi tiết schema/index, cách serialize request Redis và cách hiển thị panel theo conventions hiện có. Mọi thay đổi vượt các vùng trên hoặc thêm hành vi người dùng mới cần được nêu rõ, không tự coi là đã duyệt. Không sửa một loạt vấn đề ngoài feature.

Để chốt implementation: người dùng duyệt thiết kế/phạm vi trên; tên model khả dụng được xác minh khi cấu hình. Không cần người dùng gửi key trong chat. Key thực do người dùng đặt ở môi trường backend và môi trường deploy tương ứng.

## Nguồn thiết kế

Yêu cầu người dùng trong cuộc hội thoại hiện tại; mã và tài liệu được nêu ở phần khảo sát. Tài liệu Gemini chính thức về [SDK](https://aistudio.google.com/docs/libraries), [function calling](https://aistudio.google.com/docs/function-calling), [models](https://aistudio.google.com/docs/models). Các giới hạn, giao diện và cách lưu hành động ở trên là quyết định thiết kế đề xuất của người soạn, không phải yêu cầu bắt buộc từ Google.
