using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Data.Configurations;

public sealed class PasswordEmailChallengeConfiguration : IEntityTypeConfiguration<PasswordEmailChallenge>
{
    public void Configure(EntityTypeBuilder<PasswordEmailChallenge> builder)
    {
        builder.ToTable("PasswordEmailChallenges", "dbo");
        builder.HasKey(challenge => new { challenge.UserId, challenge.Purpose });
        builder.Property(challenge => challenge.UserId).HasMaxLength(64);
        builder.Property(challenge => challenge.Purpose).HasMaxLength(32);
        builder.Property(challenge => challenge.NormalizedEmail).HasMaxLength(256);
        builder.Property(challenge => challenge.CodeHash).HasMaxLength(256).IsUnicode(false);
        builder.Property(challenge => challenge.Version).IsRowVersion();
        builder.HasIndex(challenge => new { challenge.NormalizedEmail, challenge.Purpose });
        builder.HasIndex(challenge => challenge.IssuedAt);
    }
}
