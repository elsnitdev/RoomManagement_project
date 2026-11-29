using RoomManagement.Business.DTOs;
using RoomManagement.Domain.Entities;
using RoomManagement.Domain.Enums;

namespace RoomManagement.API.Contracts.Payments;

public sealed record PaymentResponse(Guid Id, Guid InvoiceId, decimal ClaimedAmount,
    decimal? VerifiedAmount, PaymentMethod Method, PaymentStatus Status,
    DateTime? PaidAt, DateTime CreatedAt, string? TransactionCode, string? Note,
    string? ReviewReason = null, string? SubmittedByUserId = null,
    string? SubmittedByName = null, string? SubmittedByRole = null,
    string? ReviewedByUserId = null, string? ReviewedByName = null,
    string? ReviewedByRole = null, DateTime? ReviewedAt = null)
{
    public static PaymentResponse From(Payment payment, string? reviewReason = null) => new(payment.Id, payment.InvoiceId,
        payment.ClaimedAmount, payment.VerifiedAmount, payment.PaymentMethod,
        payment.Status, payment.PaidAt, payment.CreatedAt,
        payment.TransactionCode, payment.Note, reviewReason,
        payment.SubmittedByUserId, null, null, payment.VerifiedByUserId, null, null, payment.VerifiedAt);

    public static PaymentResponse From(TenantPaymentResult result)
    {
        var payment = result.Payment;
        return new(payment.Id, payment.InvoiceId,
            payment.ClaimedAmount, payment.VerifiedAmount, payment.PaymentMethod,
            payment.Status, payment.PaidAt, payment.CreatedAt,
            payment.TransactionCode, payment.Note, result.ReviewReason,
            payment.SubmittedByUserId, result.SubmittedByName, result.SubmittedByRole,
            result.ReviewedByUserId ?? payment.VerifiedByUserId,
            result.ReviewedByName, result.ReviewedByRole,
            result.ReviewedAt ?? payment.VerifiedAt);
    }
}
