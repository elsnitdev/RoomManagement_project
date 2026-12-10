using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using RoomManagement.Data;
using RoomManagement.Domain;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Entities;

Console.OutputEncoding = Encoding.UTF8;
Console.InputEncoding = Encoding.UTF8;

if (args.Length == 0 || args[0] is "-h" or "--help" or "help")
{
    PrintUsage();
    return args.Length == 0 ? 2 : 0;
}

var command = args[0].Trim().ToLowerInvariant();
if (command is not ("disable" or "create"))
{
    Console.Error.WriteLine($"Lệnh không hợp lệ: '{args[0]}'.");
    PrintUsage();
    return 2;
}

string? userName = null;
string? password = null;
string? connectionString = null;
var readPasswordFromStdin = false;

for (var i = 1; i < args.Length; i++)
{
    switch (args[i])
    {
        case "--username" or "-u":
            if (i + 1 >= args.Length)
            {
                Console.Error.WriteLine("Thiếu giá trị cho tham số --username.");
                return 2;
            }
            userName = args[++i];
            break;

        case "--password" or "-p":
            if (i + 1 >= args.Length)
            {
                Console.Error.WriteLine("Thiếu giá trị cho tham số --password.");
                return 2;
            }
            password = args[++i];
            break;

        case "--password-stdin":
            readPasswordFromStdin = true;
            break;

        case "--connection-string" or "-c":
            if (i + 1 >= args.Length)
            {
                Console.Error.WriteLine("Thiếu giá trị cho tham số --connection-string.");
                return 2;
            }
            connectionString = args[++i];
            break;

        default:
            Console.Error.WriteLine($"Tham số không được hỗ trợ: '{args[i]}'.");
            PrintUsage();
            return 2;
    }
}

try
{
    var resolvedConnection = ResolveConnectionString(connectionString);
    var options = new DbContextOptionsBuilder<RoomManagementDbContext>()
        .UseSqlServer(resolvedConnection)
        .Options;

    await using var db = new RoomManagementDbContext(options);

    return command switch
    {
        "disable" => await DisableAdminAsync(db, userName),
        "create" => await CreateAdminAsync(db, userName, password, readPasswordFromStdin),
        _ => 2
    };
}
catch (Exception ex)
{
    Console.Error.WriteLine($"Lỗi: {ex.Message}");
    return 1;
}

static async Task<int> DisableAdminAsync(RoomManagementDbContext db, string? targetUserName)
{
    var databaseName = db.Database.GetDbConnection().Database;
    Console.WriteLine($"Đang kết nối cơ sở dữ liệu: {databaseName}");

    if (!string.IsNullOrWhiteSpace(targetUserName))
    {
        var normalized = targetUserName.Trim().ToUpperInvariant();
        var admin = await db.Users.FirstOrDefaultAsync(
            u => u.Role == UserRoles.Admin && u.NormalizedUserName == normalized);

        if (admin is null)
        {
            Console.Error.WriteLine($"Không tìm thấy tài khoản Admin có tên đăng nhập '{targetUserName.Trim()}'.");
            return 1;
        }

        if (!admin.IsActive || admin.DeletedAt is not null)
        {
            Console.WriteLine($"Tài khoản Admin '{admin.UserName}' đã ở trạng thái tắt từ trước.");
            return 0;
        }

        admin.IsActive = false;
        await db.SaveChangesAsync();
        Console.WriteLine($"Đã tắt thành công tài khoản Admin: {admin.UserName} (Id: {admin.Id}).");
        return 0;
    }

    var activeAdmins = await db.Users
        .Where(u => u.Role == UserRoles.Admin && u.IsActive && u.DeletedAt == null)
        .OrderBy(u => u.CreatedAt)
        .ToListAsync();

    if (activeAdmins.Count == 0)
    {
        Console.WriteLine("Không có tài khoản Admin nào đang hoạt động.");
        return 0;
    }

    foreach (var admin in activeAdmins)
    {
        admin.IsActive = false;
    }

    await db.SaveChangesAsync();

    Console.WriteLine($"Đã tắt thành công {activeAdmins.Count} tài khoản Admin:");
    foreach (var admin in activeAdmins)
    {
        Console.WriteLine($"  - {admin.UserName} (Id: {admin.Id})");
    }

    return 0;
}

static async Task<int> CreateAdminAsync(
    RoomManagementDbContext db,
    string? rawUserName,
    string? rawPassword,
    bool readPasswordFromStdin)
{
    var userName = rawUserName?.Trim();
    if (string.IsNullOrWhiteSpace(userName) || userName.Length is < 3 or > 50)
    {
        Console.Error.WriteLine("Tên đăng nhập Admin phải có từ 3 đến 50 ký tự.");
        return 2;
    }

    string? password = rawPassword;
    if (string.IsNullOrEmpty(password) && readPasswordFromStdin)
    {
        password = await Console.In.ReadLineAsync();
    }
    if (string.IsNullOrEmpty(password))
    {
        password = Environment.GetEnvironmentVariable("RM_ADMIN_PASSWORD");
    }

    if (string.IsNullOrEmpty(password) || password.Length < 6)
    {
        Console.Error.WriteLine("Mật khẩu Admin phải có ít nhất 6 ký tự.");
        return 2;
    }

    if (password.Length < 12)
    {
        Console.WriteLine("Cảnh báo: Khuyến nghị sử dụng mật khẩu Admin từ 12 ký tự trở lên để tăng bảo mật.");
    }

    var databaseName = db.Database.GetDbConnection().Database;
    Console.WriteLine($"Đang kết nối cơ sở dữ liệu: {databaseName}");

    var normalizedUserName = userName.ToUpperInvariant();
    var exists = await db.Users.AnyAsync(u => u.NormalizedUserName == normalizedUserName);
    if (exists)
    {
        Console.Error.WriteLine($"Tên đăng nhập '{userName}' đã tồn tại trong hệ thống. Vui lòng chọn tên khác.");
        return 1;
    }

    var passwordHasher = new PasswordHasher<AppUser>();
    var adminUser = new AppUser
    {
        Id = Guid.NewGuid().ToString(),
        UserName = userName,
        NormalizedUserName = normalizedUserName,
        Email = null,
        NormalizedEmail = null,
        RequiresEmailVerification = false,
        Role = UserRoles.Admin,
        IsActive = true,
        ApprovalStatus = ApprovalStatuses.Approved,
        IdentityVerificationStatus = IdentityVerificationStatuses.Unverified,
        MustChangePassword = false,
        CreatedAt = DateTime.UtcNow
    };

    adminUser.PasswordHash = passwordHasher.HashPassword(adminUser, password);

    await db.Users.AddAsync(adminUser);
    await db.SaveChangesAsync();

    Console.WriteLine($"Đã tạo thành công tài khoản Admin mới: {adminUser.UserName} (Id: {adminUser.Id}).");
    return 0;
}

static string ResolveConnectionString(string? explicitConnectionString)
{
    if (!string.IsNullOrWhiteSpace(explicitConnectionString))
        return explicitConnectionString.Trim();

    var envConnection = Environment.GetEnvironmentVariable("ConnectionStrings__RoomManagement");
    if (!string.IsNullOrWhiteSpace(envConnection))
        return envConnection.Trim();

    var candidateFiles = new[]
    {
        Path.GetFullPath("backend/src/RoomManagement.API/appsettings.Local.json"),
        Path.GetFullPath("backend/src/RoomManagement.API/appsettings.Development.json"),
        Path.GetFullPath("backend/src/RoomManagement.API/appsettings.json")
    };

    foreach (var path in candidateFiles)
    {
        if (!File.Exists(path))
            continue;

        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        if (doc.RootElement.TryGetProperty("ConnectionStrings", out var csSection) &&
            csSection.TryGetProperty("RoomManagement", out var csElement))
        {
            var value = csElement.GetString();
            if (!string.IsNullOrWhiteSpace(value))
                return value.Trim();
        }
    }

    throw new InvalidOperationException(
        "Không tìm thấy chuỗi kết nối ConnectionStrings:RoomManagement trong appsettings.Local.json, biến môi trường ConnectionStrings__RoomManagement hoặc tham số --connection-string.");
}

static void PrintUsage()
{
    Console.WriteLine("Cách dùng:");
    Console.WriteLine("  dotnet run --project backend/tools/AdminAccountTool -- disable [--username <ten_dang_nhap>] [--connection-string <chuoi_ket_noi>]");
    Console.WriteLine("  dotnet run --project backend/tools/AdminAccountTool -- create --username <ten_dang_nhap> [--password <mat_khau> | --password-stdin] [--connection-string <chuoi_ket_noi>]");
}
