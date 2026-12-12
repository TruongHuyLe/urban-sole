# Urban Sole — Mốc tiếp tục công việc

Cập nhật: 11/11/2026, múi giờ Asia/Saigon.

## CURRENT_SCOPE

Người dùng tạm nghỉ và yêu cầu lưu tiến trình, đóng gói quy trình để phiên sau tiếp tục đúng chỗ. Phiên này chỉ tạo tài liệu bàn giao; không sửa mã nguồn, không bắt đầu xử lý lỗi mới.

Mốc gần nhất: **đã hoàn tất review các bản sửa PDP và tạo `docs/pdp-review-v2.md`**. Chưa triển khai sửa các phát hiện của review v2. Chưa đủ bằng chứng để xác nhận luồng mua hàng an toàn xuyên suốt.

Stack: React, Express/Node.js, MongoDB/Mongoose; JWT; VNPay/MoMo. Workspace hiện tại: `D:\urban-sole`.

## FILES_USED

Đọc theo thứ tự khi tiếp tục:

1. [.codex/instructions.md](../.codex/instructions.md): quy tắc làm việc và giới hạn phạm vi.
2. [session-handoff.md](session-handoff.md): tài liệu này.
3. [pdp-review-v2.md](pdp-review-v2.md): bằng chứng, kết quả kiểm chứng và lỗi đang mở.
4. Chỉ đọc các file trực tiếp liên quan đến nhiệm vụ tiếp theo; không quét lại toàn bộ dự án.

Tài liệu nền chỉ đọc thêm khi cần: `docs/project-analysis.md`, `docs/product-evolution-plan.md`, `docs/database-redesign.md`, `docs/master-roadmap.md` và các kế hoạch implementation tương ứng. Việc có tài liệu thiết kế không có nghĩa mọi tính năng đã được triển khai hoặc nghiệm thu.

Review v2 ghi nhận `docs/pdp-review.md` và `.codex/ui-rules.md` không có trong workspace lúc kiểm tra; báo cáo cũ được tham chiếu từ `F:/Download/pdp-review.md`. Nếu tình trạng file thay đổi, xác minh lại; không phụ thuộc vào bản trong Downloads để tiếp tục công việc. `docs/pdp-review-v2.md` là báo cáo mới nhất được lưu trong dự án.

## ANALYSIS

### Trạng thái đã xác nhận

| Hạng mục | Trạng thái tại lần review gần nhất |
| --- | --- |
| PDP-01: khôi phục thêm giỏ | Hoạt động với variant v2 hợp lệ, còn hàng và đã chọn size; chưa được xác nhận an toàn toàn luồng do PDP-V2-01 |
| PDP-02: ObjectId viết hoa bị kẹt loading | Đã sửa, có test và kiểm chứng trình duyệt |
| PDP-03: SKU dài gây tràn ngang mobile | Đã sửa; SKU 64 ký tự không gây tràn ở khung 375 px; kiểm tra thêm khung 812 px |
| PDP-04: điều kiện search làm mất offer trên PDP | Vẫn mở, nằm ngoài phạm vi sửa trước đó |
| Legacy catalog | 20 bản ghi sao chép từ dataset cục bộ giữ tên, giá hiển thị và số ảnh; chưa cho mua nếu chưa có offer/tồn kho xác thực |
| Giỏ hàng và snapshot | Có metadata variant/SKU/size/color tùy chọn; giao diện giữ fallback size dạng số cho dữ liệu cũ |

### Việc cần ưu tiên: PDP-V2-01 — P1

File liên quan chính:

- `server/src/services/cart.js`: khi chưa có giỏ, tạo `_id: user._id`.
- `server/src/controllers/ControllerPayments.js`: VNPay dùng ID giỏ làm tham chiếu; callback thành công lấy giỏ hiện tại theo tham chiếu đó, tạo đơn và xóa giỏ.
- `server/test/cart-pdp.test.js`: có kiểm tra thêm đồng thời, chưa bao phủ xóa/tạo lại giỏ và callback cũ.

Lỗi được tái hiện: tạo giỏ A, xóa A, tạo giỏ B cho cùng tài khoản → B dùng lại ID của A. Callback mang tham chiếu cũ của A xử lý nội dung/số tiền của B và xóa B.

Bằng chứng từ MongoDB tạm và handler thật: A có số lượng 1, tổng 2.400.000 VND; B có số lượng 2, tổng 4.800.000 VND; callback cũ ghi đơn đã thanh toán theo B với tổng 4.800.000 VND, xóa B và redirect thành công. Email được mock; không gọi cổng thanh toán, không có giao dịch ngân hàng thật.

Phân biệt nguyên nhân: điểm yếu xác minh thanh toán và việc đọc giỏ có thể thay đổi là vấn đề cũ; chính sách dùng lại ID tài khoản cho các vòng đời giỏ là thay đổi mới. Không được xem lỗi này là đã sửa chỉ vì các test hiện tại đạt.

### Kết quả kiểm chứng gần nhất

- React PDP: **10/10 test đạt**.
- Backend: **66/66 test đạt, không bỏ qua test**.
- Client production build: **exit 0**, còn warnings tooling/lint đã ghi trong review.
- Trình duyệt: URL viết hoa tải được; thêm variant hợp lệ thành công; badge và giỏ hiển thị đúng size/màu.
- axe-core 4.7.0 trên `main` của PDP: 21 rule đạt, không báo violation; `color-contrast` chưa kết luận. Không phải chứng nhận accessibility đầy đủ.
- Console còn lỗi CDN react-bootstrap 404/MIME từ shell có sẵn.
- Đối chiếu SHA-256 của 25 file liên quan xác nhận phiên review không sửa chúng.

Đây là kết quả của phiên review ngày 10/11/2026, không phải kết quả chạy lại lúc bàn giao. Chi tiết phạm vi và giới hạn nằm trong `pdp-review-v2.md`.

## PLAN

### Quy trình cho phiên tiếp theo

1. Đọc ba tài liệu bắt buộc ở trên, báo lại mốc hiện tại ngắn gọn.
2. Kiểm tra trạng thái làm việc của các repository liên quan và các file được phép sửa. Workspace đã có thay đổi từ trước; không quy mọi diff thành thay đổi của phiên mới, không reset hoặc ghi đè công việc có sẵn.
3. Nếu người dùng yêu cầu sửa lỗi, tập trung **PDP-V2-01** trước: xác định phạm vi tối thiểu giữa vòng đời giỏ và tham chiếu thanh toán, nêu kế hoạch rồi thực hiện trong phạm vi được giao.
4. Có kiểm chứng hồi quy cho chuỗi tạo A → xóa A → tạo B → callback tham chiếu A. Đồng thời giữ tính đúng đắn khi thêm giỏ lần đầu đồng thời, cập nhật cùng giỏ và lưu metadata size/color/SKU.
5. Chạy test phù hợp với thay đổi. Chỉ mở rộng kiểm tra khi có lý do; kết quả đạt của phiên cũ không thay thế kiểm tra cho code mới.
6. Giữ PDP-02/PDP-03 hoạt động; không vô tình mở mua cho legacy chưa có dữ liệu xác thực. Chưa mở rộng inventory, search, recommendation hoặc PDP-04 nếu không được giao.
7. Cập nhật kết quả, các vấn đề còn mở và tài liệu bàn giao này để phiên sau biết chính xác đã làm đến đâu.

Không dùng callback/email/thanh toán thật để thử lỗi. Dùng dữ liệu và MongoDB tạm. Không mặc định các script/build/fixture trong `%TEMP%` vẫn tồn tại qua phiên; chúng không phải bộ kiểm thử bền vững của repository. Nếu cần thì dựng lại từ mô tả và test trong dự án.

### Prompt để tiếp tục

```text
Tiếp tục Urban Sole theo docs/session-handoff.md.
Đọc .codex/instructions.md và docs/pdp-review-v2.md.
Không quét lại toàn bộ dự án.

Nhiệm vụ: sửa PDP-V2-01 (P1), lỗi tái sử dụng ID giỏ khiến callback
VNPay cũ có thể xử lý nhầm giỏ mới.
Nêu kế hoạch ngắn trước khi coding, rồi thực hiện sửa tối thiểu và
kiểm chứng hồi quy vòng đời giỏ/callback cùng các test liên quan.
Giữ các bản sửa PDP-02/PDP-03 và tương thích dữ liệu cũ.
Không mở rộng inventory, search, recommendation hoặc PDP-04.
Không gọi thanh toán/gửi email thật; không ghi đè thay đổi có sẵn.
Cập nhật báo cáo kết quả và docs/session-handoff.md sau khi hoàn tất.
```

Prompt này là lời nhắc cho một nhiệm vụ tương lai khi người dùng gửi lại; không phải yêu cầu bắt đầu sửa ngay trong phiên bàn giao.

## IMPLEMENTATION

Chỉ tạo `docs/session-handoff.md`. Không sửa mã nguồn, test, cấu hình, dependency hoặc build; không commit/deploy. Không thay đổi các báo cáo cũ hay tài liệu trong Downloads.

## RESULT

Tiến trình, lỗi ưu tiên, bằng chứng kiểm chứng, giới hạn phạm vi và quy trình tiếp tục đã được lưu trong workspace. Phiên mới có thể phục hồi ngữ cảnh bằng cách đọc tài liệu này; không cần dựa vào khả năng nhớ tự động của cuộc trò chuyện.

## NEXT_STEP

Người dùng nghỉ. Khi quay lại, mở tài liệu này và gửi prompt tiếp tục ở trên. Chưa có bản sửa PDP-V2-01 được thực hiện trong phiên bàn giao.
