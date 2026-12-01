import { Briefcase, Building2, Globe, Linkedin, Mail } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PublicProfile } from "@/lib/profile.functions";

export function PublicProfileCard({
  profile,
  className,
}: {
  profile: PublicProfile;
  className?: string;
}) {
  const socialEntries = Object.entries(profile.socials ?? {}).filter(([, v]) => !!v);
  return (
    <div
      className={cn("rounded-xl border border-[#E0D5C3] bg-white p-2.5 text-[11px]", className)}
      data-integration="profile-card"
      data-user-id={profile.userId}
    >
      <div className="flex items-center gap-2">
        {profile.avatarUrl ? (
          <img
            src={profile.avatarUrl}
            alt={profile.displayName}
            className="size-8 rounded-full object-cover"
          />
        ) : (
          <div className="size-8 rounded-full bg-[#C25E38]/10 text-[#C25E38] grid place-items-center font-bold">
            {(profile.displayName || "?").slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <div className="truncate font-bold">{profile.displayName || "Membro"}</div>
          {profile.jobTitle && (
            <div className="truncate text-muted-foreground">{profile.jobTitle}</div>
          )}
        </div>
      </div>
      {profile.bio && (
        <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-muted-foreground">
          {profile.bio}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
        {profile.company && (
          <span className="inline-flex items-center gap-1">
            <Building2 className="size-3" /> {profile.company}
          </span>
        )}
        {profile.jobTitle && (
          <span className="inline-flex items-center gap-1">
            <Briefcase className="size-3" /> {profile.jobTitle}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {profile.linkedinUrl && (
          <a
            href={profile.linkedinUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 rounded-full border border-[#E0D5C3] px-1.5 py-0.5 hover:bg-[#F7F3EB]"
          >
            <Linkedin className="size-3" /> LinkedIn
          </a>
        )}
        {profile.email && (
          <a
            href={`mailto:${profile.email}`}
            className="inline-flex items-center gap-1 rounded-full border border-[#E0D5C3] px-1.5 py-0.5 hover:bg-[#F7F3EB]"
          >
            <Mail className="size-3" /> {profile.email}
          </a>
        )}
        {profile.website && (
          <a
            href={profile.website}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 rounded-full border border-[#E0D5C3] px-1.5 py-0.5 hover:bg-[#F7F3EB]"
          >
            <Globe className="size-3" /> Site
          </a>
        )}
        {socialEntries.map(([k, v]) => (
          <a
            key={k}
            href={v}
            target="_blank"
            rel="noreferrer noopener"
            className="rounded-full border border-[#E0D5C3] px-1.5 py-0.5 hover:bg-[#F7F3EB]"
          >
            {k}
          </a>
        ))}
      </div>
    </div>
  );
}
