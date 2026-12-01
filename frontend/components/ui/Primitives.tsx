import { useState } from "react";
import { getPerson, getProject } from "../../lib/dashboard";
import type { Tone } from "../../types/dashboard";
import { useLocale } from "../providers/LocaleProvider";

type AvatarProps =
  | { personId: string; small?: boolean }
  | {
      // Explicit identity, e.g. the signed-in user's profile, independent of sample people.
      name: string;
      initials: string;
      tone: Tone;
      imageSrc?: string | null;
      small?: boolean;
      className?: string;
      // Hide from assistive technology when adjacent text already names the person.
      decorative?: boolean;
    };

export function Avatar(props: AvatarProps) {
  if ("personId" in props) {
    const person = getPerson(props.personId);
    if (!person) return null;
    return <AvatarBadge name={person.name} initials={person.initials} tone={person.tone} small={props.small} />;
  }
  return <AvatarBadge {...props} />;
}

function AvatarBadge({
  name,
  initials,
  tone,
  imageSrc,
  small = false,
  className,
  decorative = false,
}: {
  name: string;
  initials: string;
  tone: Tone;
  imageSrc?: string | null;
  small?: boolean;
  className?: string;
  decorative?: boolean;
}) {
  // Fall back to initials when an image cannot be displayed.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(imageSrc) && imageSrc !== failedSrc;
  const classes = [
    "avatar",
    `tone-${tone}`,
    small ? "avatar-small" : "",
    showImage ? "avatar-image" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <span
      className={classes}
      title={decorative ? undefined : name}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative ? true : undefined}
    >
      {showImage && imageSrc ? (
        // A plain img: local object URLs cannot go through the Next.js image optimizer.
        <img src={imageSrc} alt="" onError={() => setFailedSrc(imageSrc)} />
      ) : (
        initials
      )}
    </span>
  );
}

export function AvatarGroup({ ids }: { ids: string[] }) {
  const { t } = useLocale();
  return (
    <span className="avatar-group">
      {ids.slice(0, 3).map((id) => (
        <Avatar key={id} personId={id} small />
      ))}
      {ids.length > 3 && (
        <span
          className="avatar avatar-small avatar-extra"
          aria-label={t("{count} more people", { count: ids.length - 3 })}
        >
          +{ids.length - 3}
        </span>
      )}
    </span>
  );
}

export function ProjectLabel({ projectId }: { projectId?: string }) {
  const { t } = useLocale();
  const project = getProject(projectId);
  return (
    <span className="project-label">
      <span className={`project-dot tone-${project?.tone ?? "violet"}`} />
      {project?.name ?? t("Lab workspace")}
    </span>
  );
}
