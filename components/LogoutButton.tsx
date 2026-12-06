"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { signOut as firebaseSignOut } from "firebase/auth";
import { toast } from "sonner";

import { auth } from "@/firebase/client";
import { signOut } from "@/lib/actions/auth.action";
import { Button } from "@/components/ui/button";

const LogoutButton = () => {
  const [isLoading, setIsLoading] = useState(false);

  const handleLogout = async () => {
    setIsLoading(true);
    try {
      await firebaseSignOut(auth).catch(() => {});
      await signOut();
      toast.success("Logged out successfully.");
      window.location.assign("/sign-in");
    } catch (error) {
      console.error("Error signing out:", error);
      toast.error("Failed to log out. Please try again.");
      setIsLoading(false);
    }
  };

  return (
    <Button
      type="button"
      onClick={handleLogout}
      disabled={isLoading}
      className="btn-secondary flex items-center gap-2"
    >
      <LogOut className="size-4" />
      <span>{isLoading ? "Logging out..." : "Logout"}</span>
    </Button>
  );
};

export default LogoutButton;
