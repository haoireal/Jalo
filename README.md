# Jalo

Desktop client **đa tài khoản** cho Zalo Web, chạy native trên **Windows và Linux** (x64), dữ liệu **tách hoàn toàn** khỏi ứng dụng Zalo PC chính thức.

> Jalo không phải sản phẩm của Zalo/VNG. Jalo nạp trang chính thức `https://chat.zalo.me/` trong một vỏ desktop riêng: không reverse-engineer API, không lưu mật khẩu.

## Tính năng

| Nhóm | Chi tiết |
|---|---|
| Đa tài khoản | Không giới hạn số tài khoản; mỗi tài khoản có session riêng (cookie, IndexedDB, cache). Kéo-thả để sắp xếp, đổi tên, đổi màu |
| Proxy riêng | Mỗi tài khoản đặt được `http://` / `socks5://` proxy riêng |
| Thông báo native | Toast Windows / libnotify Linux, ghi tên tài khoản, bấm vào là mở đúng tài khoản và đúng hội thoại. Có chế độ Không làm phiền, tắt thông báo theo từng tài khoản, ẩn nội dung |
| Badge | Số tin chưa đọc theo từng tài khoản (sidebar), overlay trên taskbar (Windows), badge trên launcher (Linux Unity/KDE), chấm đỏ ở icon khay |
| Khay hệ thống | Đóng cửa sổ thì Jalo thu xuống khay, chuyển nhanh tài khoản từ menu khay |
| Tải file | Lưu vào `Downloads/Jalo` (đổi được), tự đặt tên khi trùng, hiện tiến độ trên taskbar |
| Khởi động | Khởi động cùng hệ thống, có thể khởi động ở chế độ ẩn |
| An toàn | Link ngoài Zalo mở bằng trình duyệt mặc định, IPC đã được khóa, sandbox + contextIsolation, CSP cho UI nội bộ |
| Bền bỉ | Mất mạng thì hiện trang báo lỗi và tự thử lại; renderer crash thì tự tải lại |
| Phím tắt | `Ctrl+1..9`, `Ctrl+Tab`, `Ctrl+Shift+N`, `Ctrl+R`, `Ctrl +/−/0`, `Ctrl+,`, `F11`, `Ctrl+Q` |
| Portable | Bản `.exe` portable lưu dữ liệu cạnh file chạy (`JaloData/`) |

Nhắn tin, gọi, gửi file, sticker… là tính năng của **Zalo Web**: Zalo Web có gì thì Jalo có nấy.

## Chạy nhanh (dev)

```bash
npm ci
npm start            # Linux khi chạy bằng root: npx electron . --no-sandbox
```

## Đóng gói và triển khai

Xem **[docs/DEPLOY.md](docs/DEPLOY.md)**.
