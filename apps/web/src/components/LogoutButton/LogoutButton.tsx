import { logout } from "@/lib/logout";

interface LogoutButtonProps {
  className: string;
}

export default function LogoutButton({ className }: LogoutButtonProps) {
  return (
    <form action={logout} className="inline-flex">
      <button type="submit" className={className}>
        Log out
      </button>
    </form>
  );
}
