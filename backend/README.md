# Backend - RoomManagement

Backend sử dụng .NET 10 và SQL Server. Khi chạy ở môi trường Development, API và `dotnet ef` đọc cấu hình từ `backend/src/RoomManagement.API/appsettings.Local.json`.

## Cấu hình

Tạo `backend/src/RoomManagement.API/appsettings.Local.json` gồm:
- `ConnectionStrings:RoomManagement`: chuỗi kết nối SQL Server.
- `Jwt:SigningKey`: khóa ký JWT (tối thiểu 32 ký tự).
- `InitialAdmin:Password` *(tùy chọn)*: mật khẩu tối thiểu 12 ký tự để tạo tài khoản Admin đầu tiên nếu DB chưa có.

## Các lệnh Database

Chạy từ thư mục gốc dự án:

```powershell
# Áp dụng migration vào database
dotnet ef database update --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API

# Kiểm tra danh sách migration
dotnet ef migrations list --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API

# Tạo migration mới
dotnet ef migrations add TenMigration --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API

# Xóa migration vừa tạo (chưa update lên DB)
dotnet ef migrations remove --project backend/src/RoomManagement.Data --startup-project backend/src/RoomManagement.API
```

### Dữ liệu mẫu

```powershell
dotnet run --project backend/tools/DemoDataTool -- seed
dotnet run --project backend/tools/DemoDataTool -- status
dotnet run --project backend/tools/DemoDataTool -- reset
```

Chi tiết tài khoản mẫu xem tại [DemoDataTool/README.md](tools/DemoDataTool/README.md).

## Chạy API

```powershell
# Chạy kèm storage cục bộ (dùng cho tính năng upload ảnh phòng & chứng từ)
powershell -ExecutionPolicy Bypass -File backend/scripts/Start-LocalApi.ps1

# Hoặc chạy trực tiếp
dotnet run --project backend/src/RoomManagement.API --launch-profile http
```

API lắng nghe mặc định tại `http://localhost:5185`.

## Chạy Test

```powershell
dotnet test backend/RoomManagement.sln
```

> Các test tích hợp SQL Server chỉ chạy khi có biến môi trường `ROOMMANAGEMENT_TEST_SQLSERVER`. Test tự tạo DB tạm `RoomManagement_Tests_<guid>` và xóa sau khi xong.
