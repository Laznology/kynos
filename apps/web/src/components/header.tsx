import { Robot, SignOut } from "@phosphor-icons/react";
import { Link, useLocation } from "@tanstack/react-router";

import { logoutFn } from "../lib/server-api";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "./ui/button";

export const Header = () => {
  const isLogin = useLocation({
    select: (location) => location.pathname === "/login",
  });
  return (
    <header className="border-border bg-card shrink-0 border-b">
      <nav
        aria-label="Kynos console"
        className="flex min-h-16 items-center justify-between gap-2 px-4 py-2 sm:px-7"
      >
        <Link
          className="flex items-center gap-2.5 transition-opacity hover:opacity-85"
          to="/"
        >
          <span className="bg-primary text-primary-foreground rounded-control flex size-8 shrink-0 items-center justify-center">
            <Robot className="size-5" weight="fill" />
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-foreground text-base font-semibold">
              Kynos
            </span>
            <span className="text-muted-foreground border-border ms-1 hidden border-s ps-3 text-sm sm:inline">
              Operations console
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2 text-xs">
          <ThemeToggle />
          {!isLogin && (
            <>
              <Button
                variant="outline"
                aria-label="Open command palette"
                className="px-2.5"
                onClick={() =>
                  window.dispatchEvent(new Event("kynos:palette-open"))
                }
                title="Command palette"
                type="button"
              >
                <span className="hidden sm:inline">Commands</span>
                <kbd className="kbd">⌘K</kbd>
              </Button>
              <Button
                variant="ghost"
                aria-label="Sign out"
                className="px-3"
                onClick={async () => {
                  await logoutFn();
                  window.location.href = "/login";
                }}
                title="Sign out"
                type="button"
              >
                <SignOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
};

export default Header;
