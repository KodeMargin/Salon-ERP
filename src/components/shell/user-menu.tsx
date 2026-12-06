"use client";

import { ExternalLink, LogOut } from "lucide-react";
import Link from "next/link";
import { startTransition } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function UserMenu({ name, email, photo, detail, link, items = [], signOut }: {
  name: string;
  photo?: string | null;
  email: string;
  /** e.g. "Owner · Glam Studio" or "Platform admin". */
  detail: string;
  link?: { href: string; label: string };
  /** In-app pages (Account, Switch user) and help links; an http(s) or mailto href opens outside the app. */
  items?: { href: string; label: string }[];
  signOut: () => Promise<void>;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" className="size-9 p-0" aria-label={`Account: ${name || email}`} />}>
        <Avatar src={photo} name={name || email} className="ring-1 ring-foreground/[0.07]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
        <div className="grid gap-0.5 px-1.5 py-1.5 text-sm">
          <span className="truncate font-medium">{name || email}</span>
          {name && <span className="truncate text-xs text-muted-foreground">{email}</span>}
          <span className="truncate text-xs text-muted-foreground">{detail}</span>
        </div>
        <DropdownMenuSeparator />
        {items.map((i) => i.href.startsWith("/") ? (
          <DropdownMenuItem key={i.href} render={<Link href={i.href} />}>{i.label}</DropdownMenuItem>
        ) : (
          <DropdownMenuItem key={i.href} render={<a href={i.href} target="_blank" rel="noreferrer" />}>{i.label}</DropdownMenuItem>
        ))}
        {items.length > 0 && <DropdownMenuSeparator />}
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
