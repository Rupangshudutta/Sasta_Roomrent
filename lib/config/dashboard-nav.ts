import type { Route } from "next";
import {
  BadgeIndianRupee,
  Building2,
  CalendarCheck,
  ClipboardList,
  CreditCard,
  Gift,
  Handshake,
  Heart,
  Inbox,
  Landmark,
  LayoutDashboard,
  Percent,
  PlusCircle,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import type { UserRole } from "@/lib/auth/session";

/**
 * Notifications are reached from the bell in the shell header (it carries the
 * unread count), so they are not repeated here.
 */
export type NavItem = { href: Route; label: string; Icon: LucideIcon };

export const dashboardNav: Record<UserRole, { areaLabel: string; items: readonly NavItem[] }> = {
  tenant: {
    areaLabel: "Tenant",
    items: [
      { href: "/dashboard", label: "Overview", Icon: LayoutDashboard },
      { href: "/dashboard/bookings", label: "My requests", Icon: CalendarCheck },
      { href: "/dashboard/favorites", label: "Saved rooms", Icon: Heart },
      { href: "/dashboard/payments", label: "Payments", Icon: CreditCard },
      { href: "/dashboard/wallet", label: "Wallet", Icon: Wallet },
      { href: "/dashboard/referrals", label: "Refer & earn", Icon: Gift },
      { href: "/dashboard/profile", label: "Profile", Icon: UserRound },
    ],
  },
  owner: {
    areaLabel: "Owner",
    items: [
      { href: "/owner", label: "Overview", Icon: LayoutDashboard },
      { href: "/owner/properties", label: "My listings", Icon: Building2 },
      { href: "/owner/properties/new", label: "Add listing", Icon: PlusCircle },
      { href: "/owner/bookings", label: "Booking requests", Icon: CalendarCheck },
      { href: "/owner/payouts", label: "Payouts", Icon: Landmark },
      { href: "/owner/wallet", label: "Wallet", Icon: Wallet },
      { href: "/owner/referrals", label: "Refer & earn", Icon: Gift },
      { href: "/owner/profile", label: "Profile", Icon: UserRound },
    ],
  },
  partner: {
    areaLabel: "Partner",
    items: [
      { href: "/partner", label: "Overview", Icon: LayoutDashboard },
      { href: "/partner/leads", label: "Owner leads", Icon: ClipboardList },
      { href: "/partner/payouts", label: "Wallet", Icon: Wallet },
      { href: "/partner/profile", label: "Profile", Icon: UserRound },
    ],
  },
  admin: {
    areaLabel: "Admin",
    items: [
      { href: "/admin", label: "Overview", Icon: LayoutDashboard },
      { href: "/admin/listings", label: "Listings review", Icon: Building2 },
      { href: "/admin/users", label: "Users", Icon: Users },
      { href: "/admin/messages", label: "Contact inbox", Icon: Inbox },
      { href: "/admin/payments", label: "Payments", Icon: CreditCard },
      { href: "/admin/payouts", label: "Owner payouts", Icon: Landmark },
      { href: "/admin/commissions", label: "Commission", Icon: Percent },
      { href: "/admin/partners", label: "Partners", Icon: Handshake },
      { href: "/admin/referrals", label: "Referrals", Icon: BadgeIndianRupee },
      { href: "/admin/wallets", label: "Wallets", Icon: Wallet },
    ],
  },
};
