"use client";

import { ExternalLink, LogOut } from "lucide-react";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const initials = (s: string) => s.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export function UserMenu({ name, email, detail, link, signOut }: {
  name: string;
  email: string;
  /** e.g. "Owner · Glam Studio" or "Platform admin". */
  detail: string;
  link?: { href: string; label: string };
  signOut: () => Promise<void>;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" className="size-10 bg-card p-0 shadow-sm" aria-label={`Account: ${name || email}`} />}>
        <span className="grid size-8 place-items-center rounded-full bg-linear-to-br from-[#3b7bff] to-[#1d4ed8] text-xs font-semibold text-white">{initials(name || email)}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2">
        <div className="grid gap-0.5 px-1.5 py-1.5 text-sm">
          <span className="truncate font-medium">{name || email}</span>
          {name && <span className="truncate text-xs text-muted-foreground">{email}</span>}
          <span className="truncate text-xs text-muted-foreground">{detail}</span>
        </div>
        <DropdownMenuSeparator />
        {link && (
          <DropdownMenuItem render={<a href={link.href} target="_blank" rel="noreferrer" />}>
            <ExternalLink /> {link.label}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => startTransition(() => signOut())}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
