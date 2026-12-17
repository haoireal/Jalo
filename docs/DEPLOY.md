# Jalo: hướng dẫn đóng gói và triển khai

> Phiên bản tài liệu: 1.0.0 (04/11/2026). Stack: **Electron 45.2.2**, **electron-builder 26.18.0**, Node.js 22 LTS.

---

## 0. TL;DR

| Mục tiêu | Lệnh | Chạy ở đâu | Đầu ra (`dist/`) |
|---|---|---|---|
| Chạy thử | `npm ci && npm start` | Windows / Linux | n/a |
| Bộ cài Windows + bản portable | `npm run dist:win` | **Windows** (PowerShell) | `Jalo-1.0.0-setup-x64.exe`, `Jalo-1.0.0-portable.exe` |
| Gói Linux | `npm run dist:linux` | **Linux** x64 | `Jalo-1.0.0-linux-x86_64.AppImage`, `Jalo-1.0.0-linux-amd64.deb` |
| Thư mục chạy được, không đóng gói (debug) | `npm run dist:dir` | OS hiện tại | `win-unpacked/` hoặc `linux-unpacked/` |
| Kiểm tra cú pháp | `npm run check` | mọi nơi | n/a |

> ⚠️ Bản Windows phải build **trên Windows**. Từ Linux, electron-builder cần Wine để tạo NSIS installer và gắn icon/metadata vào `.exe` (đã thử: bước NSIS báo lỗi `wine process failed ENOENT`).

---

## 1. Kiến trúc và lý do chọn công nghệ

```
┌──────────────────────── BrowserWindow "Jalo" ─────────────────────────┐
│ Sidebar (renderer/index.html)  │  WebContentsView tài khoản đang mở    │
│  [T1] badge                    │  https://chat.zalo.me/                 │
│  [T2]                          │  session: persist:acc_<id>             │
│  [+]  🔔  ⚙                    │  preload: preload/zalo.js (Notification│
│                                │  shim → IPC → Notification native)     │
└────────────────────────────────┴────────────────────────────────────────┘
 main process: accounts.js · notifications.js · tray.js · downloads.js · autostart.js · store.js
```

**Vì sao chọn Electron mà không chọn Tauri?**

| Tiêu chí | Electron (đã chọn) | Tauri v2 |
|---|---|---|
| Engine | Chromium đóng gói kèm, **giống hệt nhau** trên Windows/Linux | WebView2 (Windows) ≠ WebKitGTK (Linux) |
| Tương thích Zalo Web (WebRTC gọi điện, chia sẻ màn hình, IndexedDB, notification) | Cao: Zalo Web vốn được kiểm thử trên Chrome | WebKitGTK có thể bị Zalo báo "trình duyệt không hỗ trợ", WebRTC/notification kém ổn định |
| Cách ly đa tài khoản | `session.fromPartition('persist:…')` có sẵn | Được, nhưng mỗi webview cần data dir riêng, khác nhau theo OS |
| Dung lượng / RAM | ~100–125 MB bộ cài, mỗi tài khoản là 1 renderer (~150–300 MB) | ~10 MB, RAM thấp hơn |
| Vận hành bởi đội nhỏ | Một engine, lỗi ở đâu cũng tái hiện được như nhau | Hai engine, debug theo từng OS |

→ Ưu tiên **chạy đúng và dễ vận hành** hơn dung lượng nhỏ.

**Cách ly với Zalo PC:** Jalo dùng `appId`/`productName`/thư mục dữ liệu riêng (`Jalo`), không đọc/ghi bất kỳ thư mục nào khác ngoài thư mục dữ liệu của nó và thư mục tải về. Cài và chạy song song với Zalo PC được, không xung đột.

---

## 2. Cấu trúc dự án

```
jalo-native/
├─ package.json             # scripts, version pin
├─ package-lock.json        # khóa dependency (dùng với npm ci)
├─ electron-builder.yml     # cấu hình đóng gói Win/Linux
├─ build/                   # icon.ico (Win), icons/*.png (Linux), icon.svg (nguồn)
├─ scripts/check.js         # node --check toàn bộ src
├─ docs/DEPLOY.md
└─ src/
   ├─ main/
   │  ├─ main.js            # entry: single-instance, window, IPC, tray, phím tắt
   │  ├─ paths.js           # chọn thư mục dữ liệu (default / portable / --data-dir)
   │  ├─ store.js           # config.json (atomic write)
   │  ├─ accounts.js        # WebContentsView + session riêng mỗi tài khoản, chặn điều hướng, quyền
   │  ├─ notifications.js   # thông báo native (+ balloon cho bản portable Windows)
   │  ├─ downloads.js       # tải file, chống trùng tên, progress taskbar
   │  ├─ context-menu.js    # chuột phải: copy/paste/ảnh/link/chính tả
   │  ├─ tray.js            # icon khay + menu
   │  ├─ autostart.js       # khởi động cùng OS (registry Run / ~/.config/autostart)
   │  └─ constants.js       # URL Zalo, domain tin cậy, User-Agent
   ├─ preload/
   │  ├─ shell.js           # API cho UI nội bộ (window.jalo)
   │  └─ zalo.js            # shim window.Notification cho trang Zalo
   ├─ renderer/             # sidebar, settings, trang offline (HTML/CSS/JS thuần, có CSP)
   └─ assets/               # icon.png, tray.png
```

---

## 3. Chuẩn bị môi trường build

### 3.1 Windows 10/11 x64 (máy build)

```powershell
# PowerShell, cài Node.js 22 LTS (chọn 1 cách)
winget install OpenJS.NodeJS.LTS
node -v      # kỳ vọng: v22.x
npm -v

cd D:\DEV\jalo-native
npm ci       # cài đúng version theo package-lock.json (~250 MB node_modules)
```

> Nếu mạng công ty chặn GitHub: `npm ci` cần tải Electron binary từ `github.com/electron/electron/releases`. Đặt mirror:
> `$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"` trước khi `npm ci`, và `$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"` trước khi build.

### 3.2 Linux x64 (Ubuntu/Debian)

```bash
# Node 22 LTS (vd qua nvm)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
exec $SHELL && nvm install 22
cd ~/jalo-native && npm ci
```

Build `.deb` cần `fakeroot`, `dpkg` (có sẵn trên Ubuntu/Debian). electron-builder tự tải `fpm` và `appimagetool`.

---

## 4. Chạy thử (dev)

```bash
npm start                 # chạy bình thường
npm run dev               # mở kèm DevTools của sidebar
npx electron . --data-dir=./tmp-data   # chạy với thư mục dữ liệu tạm, không đụng dữ liệu thật
```

- Linux khi chạy bằng **root** (container, CI): thêm `--no-sandbox`.
- Kiểm tra nhanh: `npm run check` → kỳ vọng `16/16 file OK`.

**Checklist test thủ công** (làm trên 1 máy thật trước khi phát hành):

1. Quét QR đăng nhập tài khoản 1 → nhắn/nhận tin, gửi ảnh, gửi file, tải file về.
2. Bấm `+`, đăng nhập tài khoản 2 → kiểm tra 2 tài khoản không lẫn session (đăng xuất 1 cái, cái kia vẫn còn).
3. Nhờ người khác nhắn khi Jalo đang ẩn xuống khay → có toast, bấm toast mở đúng tài khoản/hội thoại, badge tăng.
4. Gọi thoại/video trên Zalo Web (nếu tài khoản/phiên bản Zalo Web hỗ trợ) → cho phép mic/camera.
5. Đóng cửa sổ → vẫn chạy ở khay; Thoát từ menu khay → tiến trình tắt hẳn (Task Manager không còn `Jalo.exe`).
6. Mở Zalo PC cùng lúc → cả hai chạy bình thường, đăng nhập của Zalo PC không bị ảnh hưởng.

---

## 5. Đóng gói

### 5.1 Windows

```powershell
cd D:\DEV\jalo-native
npm run dist:win
dir dist\*.exe
```

Kỳ vọng:

| File | Dùng khi |
|---|---|
| `Jalo-1.0.0-setup-x64.exe` | **Khuyến nghị**. Bộ cài NSIS có wizard: chọn cài cho user hiện tại hoặc toàn máy, chọn thư mục, tạo shortcut Desktop và Start Menu |
| `Jalo-1.0.0-portable.exe` | Chạy không cần cài (USB, máy không có quyền admin). Dữ liệu ở `JaloData\` cạnh file `.exe` |
| `win-unpacked\` | Thư mục chạy được (debug, hoặc tự nén zip phát hành) |

**Bản portable dạng thư mục (zip):** tạo file rỗng tên `jalo.portable` cạnh `Jalo.exe` trong `win-unpacked\` → dữ liệu sẽ lưu ở `win-unpacked\JaloData\`. Nén cả thư mục để phân phối.

### 5.2 Linux

```bash
npm run dist:linux
ls -lh dist/*.AppImage dist/*.deb
```

Đã build thử thành công trong môi trường Linux x64 (04/11/2026):
`Jalo-1.0.0-linux-x86_64.AppImage` (~120 MB), `Jalo-1.0.0-linux-amd64.deb` (~97 MB).

### 5.3 Tăng version

Sửa `"version"` trong `package.json` (vd `1.0.1`) → build lại. Tên file đầu ra tự đổi theo.

### 5.4 Ký số (khuyến nghị cho triển khai hàng loạt)

Bản chưa ký sẽ bị **SmartScreen** cảnh báo "Windows protected your PC" lần đầu chạy. Muốn ký:

```powershell
# Chứng chỉ code signing dạng .pfx
$env:CSC_LINK="C:\certs\company-codesign.pfx"
$env:CSC_KEY_PASSWORD="********"
npm run dist:win
# Kiểm tra
Get-AuthenticodeSignature .\dist\Jalo-1.0.0-setup-x64.exe | Format-List Status,SignerCertificate
```

Nếu dùng chứng chỉ trên token/HSM hoặc Azure Trusted Signing, xem tài liệu electron-builder "Code Signing → Windows" (cấu hình `win.azureSignOptions` hoặc `win.signtoolOptions`) và thử trên 1 máy trước.

> Đổi `homepage` trong `package.json` (đang là placeholder `https://github.com/your-org/jalo-native`) thành URL nội bộ thật; trường này được ghi vào metadata gói `.deb`.

---

## 6. Triển khai

### 6.1 Windows: từng máy

Chạy `Jalo-1.0.0-setup-x64.exe` → Next → chọn "Only for me" (không cần admin) hoặc "Anyone who uses this computer" (cần admin).

### 6.2 Windows: hàng loạt (~100+ PC)

Bộ cài NSIS của electron-builder nhận tham số dòng lệnh:

| Tham số | Ý nghĩa |
|---|---|
| `/S` | Cài im lặng |
| `/allusers` | Cài cho toàn máy (`Program Files`), cần quyền admin/SYSTEM |
| `/currentuser` | Cài cho user đang chạy lệnh (`%LOCALAPPDATA%\Programs`) |
| `/D=C:\Path` | Thư mục cài, **phải đặt cuối cùng**, không để trong ngoặc kép |

> Hãy chạy thử các tham số trên **1 máy test** trước khi đẩy diện rộng.

**Cách 1: Script PowerShell đẩy từ share (PDQ Deploy / GPO Startup Script / Intune Win32 app)**

```powershell
# deploy-jalo.ps1: chạy với quyền SYSTEM/Admin trên máy đích
$ErrorActionPreference = 'Stop'
$src   = '\\fileserver\software\Jalo\Jalo-1.0.0-setup-x64.exe'
$local = "$env:TEMP\Jalo-setup.exe"
$log   = "$env:ProgramData\Jalo-deploy.log"

Copy-Item $src $local -Force
$p = Start-Process -FilePath $local -ArgumentList '/S','/allusers' -Wait -PassThru
"$(Get-Date -f s) $env:COMPUTERNAME exit=$($p.ExitCode)" | Add-Content $log
Remove-Item $local -Force
exit $p.ExitCode
```

Kiểm tra trên máy đích:

```powershell
Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
                 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
  Where-Object DisplayName -like 'Jalo*' | Select-Object DisplayName, DisplayVersion, InstallLocation, UninstallString
```

Kỳ vọng: có 1 dòng `Jalo 1.0.0` kèm `DisplayVersion 1.0.0`.

**Cách 2: Intune (Win32 app)**: đóng gói `.exe` bằng `IntuneWinAppUtil.exe`, Install command `Jalo-1.0.0-setup-x64.exe /S /allusers`, Uninstall command lấy từ `UninstallString` ở trên + ` /S`, Detection rule: file `Jalo.exe` trong `InstallLocation`.

**Gỡ cài đặt im lặng:**

```powershell
$u = Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
                      'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
     Where-Object DisplayName -like 'Jalo*' | Select-Object -First 1
if ($u) { Start-Process -FilePath ($u.UninstallString -replace '"','') -ArgumentList '/S' -Wait }
```

Gỡ cài đặt **không xóa** dữ liệu đăng nhập (`deleteAppDataOnUninstall: false`). Muốn xóa hẳn: xem mục 7.

### 6.3 Linux

**Debian/Ubuntu: dùng `.deb` (khuyến nghị):**

```bash
sudo apt install ./Jalo-1.0.0-linux-amd64.deb
jalo &                       # hoặc mở từ menu ứng dụng
dpkg -s jalo-native | grep -E 'Status|Version'   # kỳ vọng: install ok installed / 1.0.0
# Gỡ:
sudo apt remove jalo-native
```

**AppImage (mọi distro):**

```bash
chmod +x Jalo-1.0.0-linux-x86_64.AppImage
./Jalo-1.0.0-linux-x86_64.AppImage
```

- Cần FUSE 2: Ubuntu 22.04 `sudo apt install libfuse2`; Ubuntu 24.04 `sudo apt install libfuse2t64`.
- Ubuntu 23.10+/24.04 chặn unprivileged user namespaces qua AppArmor → AppImage có thể báo lỗi sandbox. Nên dùng `.deb`. Nếu bắt buộc dùng AppImage: chạy với `--no-sandbox` (giảm lớp bảo vệ của Chromium) hoặc tạo AppArmor profile cho file AppImage.
- Icon khay trên GNOME cần extension **AppIndicator** (`gnome-shell-extension-appindicator`). Không có extension thì khi đóng cửa sổ Jalo vẫn chạy ẩn; mở lại bằng cách chạy lại Jalo (single-instance sẽ hiện cửa sổ cũ) hoặc tắt "Thu nhỏ xuống khay" trong Cài đặt.

---

## 7. Dữ liệu, sao lưu, cách ly

| OS / chế độ | Thư mục dữ liệu |
|---|---|
| Windows (cài đặt) | `%APPDATA%\Jalo` |
| Linux (deb/AppImage) | `~/.config/Jalo` |
| Portable `.exe` | `<thư mục chứa .exe>\JaloData` |
| Có file `jalo.portable` cạnh file chạy | `<thư mục đó>\JaloData` |
| `--data-dir=<path>` hoặc biến `JALO_DATA_DIR` | `<path>` (ưu tiên cao nhất) |

Bên trong thư mục dữ liệu:

```
config.json                # tài khoản, cài đặt, vị trí cửa sổ
Partitions/acc_<id>/       # session từng tài khoản (cookie, IndexedDB, cache)
logs/  crashes/
```

**Chạy nhiều bộ Jalo độc lập trên cùng máy** (vd tách nhóm CSKH và kế toán):

```powershell
& "$env:LOCALAPPDATA\Programs\Jalo\Jalo.exe" --data-dir="D:\JaloProfiles\CSKH"
```

(đường dẫn `Jalo.exe` lấy từ `InstallLocation` ở mục 6.2). Mỗi `--data-dir` có khóa single-instance riêng.

**Sao lưu / chuyển máy:** thoát hẳn Jalo (`Ctrl+Q` hoặc khay → Thoát) → copy cả thư mục dữ liệu sang máy mới cùng đường dẫn. Lưu ý: Zalo có thể yêu cầu đăng nhập lại khi phát hiện thiết bị khác.

**Xóa sạch:**

```powershell
Stop-Process -Name Jalo -ErrorAction SilentlyContinue
Remove-Item "$env:APPDATA\Jalo" -Recurse -Force     # ⚠️ mất mọi phiên đăng nhập trong Jalo
```

**Xác minh không đụng dữ liệu Zalo PC:** dùng Process Monitor (Sysinternals), filter `Process Name is Jalo.exe` + `Operation is WriteFile` → mọi đường dẫn ghi chỉ nằm trong thư mục dữ liệu Jalo, thư mục tải về, `%TEMP%`.

**Xóa tài khoản trong app:** session bị xóa ngay; thư mục `Partitions/acc_<id>` được xóa hẳn ở lần khởi động sau (lúc đang chạy file còn bị khóa).

---

## 8. Cấu hình (`config.json`)

Chỉnh qua giao diện **Cài đặt** (`Ctrl+,`). Nếu sửa tay thì phải thoát Jalo trước.

| Key | Mặc định | Ghi chú |
|---|---|---|
| `settings.closeToTray` | `true` | Đóng cửa sổ → thu xuống khay |
| `settings.startWithOS` | `false` | Windows: registry `HKCU\...\Run`; Linux: `~/.config/autostart/jalo-*.desktop`. Chỉ áp dụng cho bản đã đóng gói |
| `settings.startMinimized` | `false` | Tương đương chạy với `--hidden` |
| `settings.hardwareAcceleration` | `true` | Tắt nếu màn hình đen/nhấp nháy (cần khởi động lại) |
| `settings.notifications` / `notificationPreview` / `notificationSound` / `dnd` | `true/true/true/false` | |
| `settings.downloadDir` | `""` | Rỗng = `Downloads/Jalo` |
| `settings.askDownloadLocation` | `false` | |
| `settings.spellcheck` | `false` | vi + en-US nếu Chromium có từ điển |
| `settings.allowDevTools` | `false` | F12 trong view Zalo |
| `accounts[].proxy` | `""` | `host:port`, `http://host:port`, `socks5://host:port`. Rỗng = proxy hệ thống |

Tham số dòng lệnh: `--data-dir=<path>`, `--hidden` (khởi động ẩn), `--dev` (DevTools sidebar, chỉ khi chạy từ source).

---

## 9. Cập nhật phiên bản

Hiện **chưa** tích hợp auto-update (tránh cần server phát hành). Quy trình:

1. Tăng `version` → build → kiểm tra checklist mục 4.
2. Windows: chạy bộ cài mới đè lên (`/S /allusers` với script mục 6.2). Dữ liệu ở `%APPDATA%\Jalo` được giữ nguyên.
3. Linux: `sudo apt install ./Jalo-<ver>-linux-amd64.deb` (tự nâng cấp), hoặc thay file AppImage.

Muốn auto-update: thêm `electron-updater`, cấu hình `publish` (generic HTTP server nội bộ / MinIO bucket public-read chứa `latest.yml` + installer). Đây là thay đổi riêng, cần test thêm.

---

## 10. Xử lý sự cố

| Triệu chứng | Nguyên nhân khả dĩ nhất | Cách xử lý |
|---|---|---|
| Màn hình trắng/đen, nhấp nháy | Driver GPU | Cài đặt → tắt "Tăng tốc phần cứng" → khởi động lại. Không mở được cài đặt: sửa `"hardwareAcceleration": false` trong `config.json` |
| Trang "Không kết nối được Zalo" | Mất mạng / proxy sai / firewall chặn `*.zalo.me` | Kiểm tra proxy của tài khoản; thử `Test-NetConnection chat.zalo.me -Port 443` (PowerShell) → kỳ vọng `TcpTestSucceeded : True`. Trên MikroTik kiểm tra rule chặn domain/L7 |
| Zalo báo "trình duyệt không được hỗ trợ" | Zalo đổi cách nhận diện trình duyệt | Jalo đã gửi User-Agent Chrome chuẩn (`constants.js → chromeUserAgent`). Cập nhật Electron lên bản mới hơn rồi build lại |
| Không hiện thông báo (Windows) | Windows Focus Assist / tắt thông báo cho app; bản portable không có shortcut AUMID | Settings → System → Notifications → bật cho **Jalo**. Bản portable dùng balloon ở khay; muốn toast chuẩn thì dùng bộ cài |
| Không hiện thông báo (Linux) | Không có notification daemon | Cài/kiểm tra `notify-send test` |
| Không thấy icon khay (GNOME) | Thiếu AppIndicator | `sudo apt install gnome-shell-extension-appindicator` rồi logout/login |
| Badge không đúng số | Jalo đọc số tin chưa đọc từ tiêu đề tab Zalo Web, dạng `(3) …` | Nếu Zalo đổi định dạng tiêu đề: sửa `parseUnread()` trong `src/main/accounts.js` |
| Mở Jalo lần 2 không có cửa sổ mới | Chạy đơn bản theo thư mục dữ liệu (thiết kế) | Lần mở thứ 2 sẽ đưa cửa sổ cũ lên. Muốn bộ độc lập thứ hai thì dùng `--data-dir` |
| Một tài khoản bị lỗi lạ | Cache/phiên hỏng | Chuột phải avatar → Tải lại; vẫn lỗi thì Đăng xuất rồi quét QR lại |
| Log | | `<data-dir>/logs/`. Chạy từ terminal để xem stdout: `& "…\Jalo.exe" --enable-logging` |

---

## 11. Giới hạn đã biết

- **Tính năng = Zalo Web.** Những gì chỉ có trên Zalo PC (ví dụ công cụ chụp màn hình tích hợp, một số tùy chọn đồng bộ) sẽ không có. Jalo bổ sung phần desktop: đa tài khoản, khay, thông báo, badge, proxy, tải file.
- Chia sẻ màn hình trong cuộc gọi: Jalo tự chọn **màn hình chính** vì Electron không có hộp thoại chọn cửa sổ/màn hình sẵn.
- Nếu Zalo Web chuyển sang Service Worker push notification, shim `window.Notification` sẽ không bắt được. Khi đó cần bổ sung xử lý trong `preload/zalo.js`.
- Mỗi tài khoản là 1 tiến trình renderer chạy nền (`backgroundThrottling: false` để nhận tin kịp thời), tốn khoảng 150–300 MB RAM mỗi tài khoản.
- Việc dùng nhiều tài khoản/proxy phải tuân thủ điều khoản sử dụng của Zalo.

---

## 12. Bảo mật: tóm tắt thiết kế

- Mọi webContents chạy với `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- Trang Zalo **không** thấy bridge IPC: shim notification được tiêm qua `contextBridge.executeInMainWorld` với closure, không gán biến global.
- IPC `jalo:*` chỉ chấp nhận từ sidebar/cửa sổ cài đặt; dữ liệu đầu vào (id, màu, proxy) được validate ở main process.
- Điều hướng/popup chỉ được phép trong các domain `zalo.me`, `zalo.vn`, `zaloapp.com`, `zadn.vn`, `zdn.vn` (HTTPS). Mọi link khác mở bằng trình duyệt mặc định; `file://` và các scheme lạ bị chặn.
- Quyền trình duyệt (mic, camera, notification, clipboard, fullscreen, chia sẻ màn hình) chỉ cấp cho domain Zalo; geolocation và các quyền khác bị từ chối.
- `<webview>` bị cấm toàn cục; UI nội bộ có CSP `script-src 'self'`.
