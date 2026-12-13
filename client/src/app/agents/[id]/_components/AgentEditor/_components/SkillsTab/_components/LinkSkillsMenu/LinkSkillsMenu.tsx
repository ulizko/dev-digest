"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared";
import { s } from "./styles";

export function LinkSkillsMenu({
  skills,
  disabled,
  onLink,
}: {
  skills: SkillListItem[];
  disabled: boolean;
  onLink: (skillIds: string[]) => void;
}) {
  const t = useTranslations("agents");
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  const ref = React.useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setPicked([]);
  };

  React.useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      ref.current?.querySelector("button")?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const link = () => {
    onLink(picked);
    close();
  };

  return (
    <div ref={ref} style={s.wrap}>
      <Button
        size="sm"
        icon="Plus"
        iconRight="ChevronDown"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {t("skills.link")}
      </Button>
      {open && (
        <div role="dialog" aria-label={t("skills.link")} style={s.panel}>
          {skills.length === 0 ? (
            <p style={s.none}>{t("skills.allLinked")}</p>
          ) : (
            <>
              <div style={s.list}>
                {skills.map((sk) => (
                  <Checkbox
                    key={sk.id}
                    checked={picked.includes(sk.id)}
                    onChange={() => toggle(sk.id)}
                    label={<span className="mono">{sk.name}</span>}
                  />
                ))}
              </div>
              <div style={s.footer}>
                <Button size="sm" kind="primary" disabled={picked.length === 0} onClick={link}>
                  {t("skills.linkSelected", { count: picked.length })}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
