"use client";

import { Bell as BellIcon } from "lucide-react";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type Notice = { id: string; title: string; created_at: string; read: boolean };

/** 1.83: the notifications centre in the header. The list comes from the server; opening one marks it read. */
export function Bell({ items, unread, open, markAll }: {
  items: Notice[];
  unread: number;
  open: (id: string) => Promise<void>;
  markAll: () => Promise<void>;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="relative text-muted-foreground" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} />}>
        <BellIcon />
        {unread > 0 && <span aria-hidden className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] leading-none font-medium text-white">{unread > 9 ? "9+" : unread}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 rounded-xl p-1.5">
        <div className="flex items-center px-1.5 py-1 text-sm font-medium">Notifications</div>
        <DropdownMenuSeparator />
        {items.length === 0 && <p className="px-1.5 py-3 text-sm text-muted-foreground">Nothing yet. Low stock, online bookings and time-off requests show up here.</p>}
        {items.map((n) => (
          <DropdownMenuItem key={n.id} onClick={() => startTransition(() => open(n.id))} className="grid items-start gap-0.5 py-2">
            <span className={n.read ? "text-muted-foreground" : "font-medium"}>{!n.read && <span aria-hidden className="mr-1.5 inline-block size-2 rounded-full bg-brand" />}{n.title}</span>
            <span className="text-xs text-muted-foreground">{n.created_at}</span>
          </DropdownMenuItem>
        ))}
        {unread > 0 && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => startTransition(() => markAll())}>Mark all as read</DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
