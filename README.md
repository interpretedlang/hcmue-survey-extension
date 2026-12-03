# HCMUE Survey Autofill v1.2

Extension Chrome/Edge, Manifest V3. Chọn **radio cuối trong từng nhóm câu hỏi** và điền `không` vào ô phản hồi văn bản. Không tự bấm Gửi.

## Cài đặt

1. Giải nén ZIP và mở `chrome://extensions`.
2. Bật Developer mode, chọn **Load unpacked**, chọn thư mục `hcmue-survey-extension`.
3. Nếu đã cài bản cũ: xóa bản cũ hoặc chép đè rồi bấm Reload.
4. Mở trang khảo sát, đợi tải xong, bấm extension > **Tự động điền**.
5. **Kiểm tra trực quan từng câu trước khi gửi.**

## Thay đổi v1.2

- Fix lỗi 227 radio cùng có `name="radio-buttons-group"` bị gộp thành 1 nhóm.
- Nhận diện nhóm qua `.MuiRadioGroup-root`, `.MuiFormGroup-root`, `[role="radiogroup"]` và cấu trúc DOM.
- Phân tách `name` trong DOM khi nhiều nhóm dùng chung tên (có thể ảnh hưởng việc gửi trên một số biểu mẫu; kiểm tra cẩn thận).
- Tìm thêm `input[type=text]`, `role=textbox` và `contenteditable` (không chỉ textarea).
- Báo cáo số nhóm còn checked sau khi điền.

## Giới hạn

Chưa thể xác minh HTML thật của trang khi JavaScript chạy từ bên ngoài trình duyệt của bạn. Nếu nút báo thiếu nhóm, chọn sai, hoặc trang không ghi nhận kết quả, vui lòng bấm **Kiểm tra form > Sao chép báo cáo** và gửi báo cáo, kèm ảnh chụp một câu hỏi.
