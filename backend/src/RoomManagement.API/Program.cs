using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using RoomManagement.API.Authentication;
using RoomManagement.API.Filters;
using RoomManagement.API.Infrastructure;
using RoomManagement.API.Infrastructure.Errors;
using RoomManagement.Business;
using RoomManagement.Business.Interfaces;
using RoomManagement.Business.Services;
using RoomManagement.Data;

var builder = WebApplication.CreateBuilder(args);

if (builder.Environment.IsDevelopment())
{
  // Local runs use console/debug output. The default Windows Event Log provider can be
  // disposed while a background worker is still reporting a shutdown error.
  builder.Logging.ClearProviders();
  builder.Logging.AddConsole();
  builder.Logging.AddDebug();
  builder.Configuration.AddJsonFile("appsettings.Local.json", optional: true, reloadOnChange: true);
}

var envFileCandidates = new[]
{
  Path.Combine(builder.Environment.ContentRootPath, ".env"),
  Path.Combine(AppContext.BaseDirectory, ".env")
}
.Select(Path.GetFullPath)
.Distinct(StringComparer.OrdinalIgnoreCase);

foreach (var envPath in envFileCandidates)
{
  if (!File.Exists(envPath)) continue;
  var envSettings = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
  foreach (var line in File.ReadLines(envPath))
  {
    var trimmed = line.Trim();
    if (trimmed.Length == 0 || trimmed.StartsWith('#')) continue;
    if (trimmed.StartsWith("export ", StringComparison.Ordinal))
      trimmed = trimmed[7..].Trim();
    var separator = trimmed.IndexOf('=');
    if (separator <= 0) continue;
    var key = trimmed[..separator].Trim();
    if (string.IsNullOrWhiteSpace(key)) continue;
    var value = trimmed[(separator + 1)..].Trim();
    if (value.Length >= 2 && ((value[0] == '"' && value[^1] == '"') ||
                              (value[0] == '\'' && value[^1] == '\'')))
      value = value[1..^1];
    envSettings[key.Replace("__", ":")] = value;
  }
  if (envSettings.Count > 0)
    builder.Configuration.AddInMemoryCollection(envSettings);
}
builder.Configuration.AddEnvironmentVariables();

builder.Services.AddRoomManagementData(builder.Configuration);
builder.Services.AddRoomManagementBusiness();
builder.Services.AddRoomManagementAuthentication(builder.Configuration);
var corsArrayOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
var corsRawOrigins = builder.Configuration["Cors:AllowedOrigins"];
var corsSplitOrigins = string.IsNullOrWhiteSpace(corsRawOrigins)
    ? []
    : corsRawOrigins.Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
var allowedCorsOrigins = corsArrayOrigins
    .Concat(corsSplitOrigins)
    .Select(origin => origin.Trim().TrimEnd('/'))
    .Where(origin => !string.IsNullOrWhiteSpace(origin))
    .Distinct(StringComparer.OrdinalIgnoreCase)
    .ToArray();
builder.Services.AddCors(options =>
{
  options.AddPolicy("FrontendCors", policy =>
  {
    if (allowedCorsOrigins.Contains("*"))
    {
      policy.AllowAnyOrigin()
          .AllowAnyHeader()
          .AllowAnyMethod();
    }
    else if (allowedCorsOrigins.Length > 0)
    {
      policy.WithOrigins(allowedCorsOrigins)
          .AllowAnyHeader()
          .AllowAnyMethod();
    }
  });
});
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentLandlord, AuthenticatedLandlord>();
builder.Services.AddScoped<PropertyService>();
builder.Services.AddScoped<RoomService>();
builder.Services.AddScoped<RoomImageService>();
builder.Services.AddScoped<ContractDocumentService>();
builder.Services.AddHostedService<BlobCleanupWorker>();
builder.Services.AddScoped<RoomBatchService>();
builder.Services.AddScoped<ContractService>();
builder.Services.AddScoped<ContractRulesService>();
builder.Services.AddScoped<ContractRulesEvidenceService>();
builder.Services.AddScoped<BillingInputService>();
builder.Services.AddScoped<MeterImportService>();
builder.Services.AddScoped<MonthlyInvoiceCalculator>();
builder.Services.AddScoped<InvoiceService>();
builder.Services.AddScoped<SettlementOverviewService>();
builder.Services.AddScoped<PaymentService>();
builder.Services.AddScoped<LandlordPaymentService>();
builder.Services.AddScoped<PaymentEvidenceService>();
builder.Services.AddScoped<SettlementRefundEvidenceService>();
builder.Services.AddHostedService<ContractExpiryWorker>();
builder.Services.AddHttpClient("NotificationEmail", client => client.Timeout = TimeSpan.FromSeconds(15));
builder.Services.AddSingleton<SendGridEmailClient>();
builder.Services.AddScoped<IEmailOtpSender, SendGridOtpSender>();
builder.Services.AddHostedService<NotificationEmailWorker>();
builder.Services.AddRateLimiter(options =>
{
  options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
  options.AddPolicy("registration-email-verification", context => RateLimitPartition.GetFixedWindowLimiter(
      context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
      _ => new FixedWindowRateLimiterOptions { PermitLimit = 25, Window = TimeSpan.FromMinutes(5) }));
  options.AddPolicy("password-otp", context => RateLimitPartition.GetFixedWindowLimiter(
      context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
      _ => new FixedWindowRateLimiterOptions { PermitLimit = 25, Window = TimeSpan.FromMinutes(5) }));
});

builder.Services.AddControllers(options =>
{
  options.Filters.Add<GlobalExceptionFilter>();
  options.Filters.Add<MustChangePasswordFilter>();
})
    .AddJsonOptions(options =>
        options.JsonSerializerOptions.Converters.Add(
            new JsonStringEnumConverter(allowIntegerValues: false)));
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddProblemDetails(options =>
{
  options.CustomizeProblemDetails = context =>
  {
    var problem = context.ProblemDetails;
    problem.Instance ??= context.HttpContext.Request.Path;
    problem.Extensions["traceId"] = context.HttpContext.TraceIdentifier;
    if (!problem.Extensions.ContainsKey("code"))
    {
      problem.Extensions["code"] = problem.Status switch
      {
        StatusCodes.Status400BadRequest => "BAD_REQUEST",
        StatusCodes.Status401Unauthorized => "UNAUTHORIZED",
        StatusCodes.Status403Forbidden => "FORBIDDEN",
        StatusCodes.Status404NotFound => "NOT_FOUND",
        StatusCodes.Status405MethodNotAllowed => "METHOD_NOT_ALLOWED",
        StatusCodes.Status409Conflict => "CONFLICT",
        StatusCodes.Status422UnprocessableEntity => "INVALID_OPERATION",
        StatusCodes.Status500InternalServerError => "INTERNAL_ERROR",
        StatusCodes.Status501NotImplemented => "NOT_IMPLEMENTED",
        _ => "HTTP_ERROR"
      };
    }
  };
});
builder.Services.Configure<ApiBehaviorOptions>(options =>
{
  options.InvalidModelStateResponseFactory = context =>
  {
    var problem = new ValidationProblemDetails(context.ModelState)
    {
      Status = StatusCodes.Status400BadRequest,
      Title = "Dữ liệu yêu cầu không hợp lệ",
      Instance = context.HttpContext.Request.Path
    };
    problem.Extensions["code"] = "VALIDATION_ERROR";
    problem.Extensions["traceId"] = context.HttpContext.TraceIdentifier;
    return new BadRequestObjectResult(problem)
    {
      ContentTypes = { "application/problem+json" }
    };
  };
});

var app = builder.Build();
_ = app.Services.GetRequiredService<IOptions<JwtOptions>>().Value;

try
{
  using var scope = app.Services.CreateScope();
  var seeder = scope.ServiceProvider.GetRequiredService<RoomManagement.Data.Seeders.AdminUserSeeder>();
  await seeder.SeedAsync();
}
catch (Exception ex)
{
  var logger = app.Services.GetRequiredService<ILogger<Program>>();
  logger.LogError(ex, "Đã xảy ra lỗi trong quá trình khởi tạo dữ liệu ban đầu (Data Seeding).");
  throw;
}

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseCors("FrontendCors");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapGet("/health", () => Results.Ok(new { status = "ok" })).AllowAnonymous();
app.MapControllers();
app.Run();

public partial class Program { }
