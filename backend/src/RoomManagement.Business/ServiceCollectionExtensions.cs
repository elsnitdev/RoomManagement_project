using Microsoft.Extensions.DependencyInjection;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Services;

namespace RoomManagement.Business;

/// <summary>
/// Lớp mở rộng đăng ký các dịch vụ thuộc tầng Business vào DI Container.
/// Giúp giữ cho Program.cs gọn gàng, tuân thủ nguyên tắc Clean Architecture.
/// </summary>
public static class ServiceCollectionExtensions
{
        public static IServiceCollection AddRoomManagementBusiness(this IServiceCollection services)
        {
                // Đăng ký các Service xử lý nghiệp vụ (Services)
                services.AddScoped<IUserService, UserService>();
                services.AddScoped<IAuthenticationService, AuthenticationService>();
                services.AddScoped<PasswordOtpService>();
                services.AddScoped<RegistrationEmailVerificationService>();
                services.AddScoped<RegistrationEmailChallengeService>();
                services.AddScoped<ILandlordApprovalService, LandlordApprovalService>();
                services.AddScoped<ITenantProfileService, TenantProfileService>();
                services.AddScoped<ITenantRegistrationService, TenantRegistrationService>();
                services.AddScoped<IManagerService, ManagerService>();
                services.AddSingleton<TenantLookupRateLimiter>();
                services.AddScoped<IRequestService, RequestService>();
                services.AddScoped<RequestService>();
                services.AddScoped<INotificationService, NotificationService>();

                return services;
        }
}
