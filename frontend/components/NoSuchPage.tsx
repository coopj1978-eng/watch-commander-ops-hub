import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Lock, MapPinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";

/** The page's only heading, so it's one to a screen reader too. */
const Title = ({ children }: { children: ReactNode }) => <span role="heading" aria-level={1} className="text-lg font-semibold">{children}</span>;
const toHome = <Button asChild><Link to="/">Go to Home</Link></Button>;

/** An address with nothing at it: an old bookmark, or a link cut short. It used to be a blank screen. */
export function NoSuchPage() {
  return (
    <EmptyState
      icon={MapPinOff}
      title={<Title>There's no page here</Title>}
      description="The link may be an old one, or part of it may be missing."
      action={toHome}
      className="mx-auto mt-6 max-w-md md:mt-12"
    />
  );
}

/** A page the admin hasn't switched on for firefighters yet. */
export function NotSwitchedOn({ name }: { name?: string }) {
  return (
    <EmptyState
      icon={Lock}
      title={<Title>{name ? `${name} isn't switched on yet` : "Not switched on yet"}</Title>}
      description="Your Watch Commander is bringing the hub in a bit at a time. This part will be in your menu when it's ready."
      action={toHome}
      className="mx-auto mt-6 max-w-md md:mt-12"
    />
  );
}
