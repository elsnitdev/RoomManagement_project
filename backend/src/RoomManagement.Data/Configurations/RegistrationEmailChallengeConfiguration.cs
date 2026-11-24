using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RoomManagement.Domain.Entities;

namespace RoomManagement.Data.Configurations;

public sealed class RegistrationEmailChallengeConfiguration : IEntityTypeConfiguration<RegistrationEmailChallenge>
{
    public void Configure(EntityTypeBuilder<RegistrationEmailChallenge> builder)
    {
        builder.ToTable("RegistrationEmailChallenges", "dbo");
        builder.HasKey(challenge => new { challenge.NormalizedEmail, challenge.Role });
        builder.Property(challenge => challenge.NormalizedEmail).HasMaxLength(256);
        builder.Property(challenge => challenge.Role).HasMaxLength(20);
        builder.Property(challenge => challenge.CodeHash).HasMaxLength(256).IsUnicode(false);
        builder.Property(challenge => challenge.Version).IsRowVersion();
        builder.HasIndex(challenge => challenge.IssuedAt);
    }
}
