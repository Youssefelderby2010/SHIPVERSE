import { useId } from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BellRing,
  Building2,
  ChartSpline,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CirclePlay,
  CircleSlash2,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileClock,
  FilterX,
  Globe2,
  Inbox,
  Info,
  KeyRound,
  LayoutGrid,
  LockKeyhole,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageSquareText,
  MoonStar,
  Network,
  Package2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PhoneCall,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
  Search,
  SendHorizontal,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  SquarePen,
  Store,
  SunMedium,
  Tags,
  TriangleAlert,
  Truck,
  UserRound,
  UsersRound,
  WalletCards,
  WifiOff,
  X,
} from 'lucide-react';

/**
 * Standardized SHIPVERSE iconography constants.
 * Exclusively uses crisp stroke-based Lucide Icons across the entire application.
 */
export const ICON_STROKE = 1.8;

export const ICON_SIZES = {
  sidebar: 20,
  header: 19,
  action: 18,
  kpi: 19,
  table: 16,
  inline: 15,
} as const;

/**
 * Centralized icon registry mapped strictly to real implemented modules & actions.
 * Uses modern, optically balanced Lucide glyphs with cohesive rounded geometry.
 */
export const ShipverseIcons = {
  // Modules
  dashboard: LayoutGrid,
  companies: Building2,
  requests: Inbox,
  subscriptions: WalletCards,
  analytics: ChartSpline,
  audit: FileClock,
  profile: Building2,
  branches: Network,
  users: UsersRound,
  couriers: Truck,
  shipments: Package2,
  merchants: Store,
  customers: UserRound,
  pricing: Tags,
  finance: WalletCards,
  returns: RotateCcw,
  complaints: MessageSquareText,
  notifications: BellRing,
  security: ShieldCheck,
  shield: Shield,
  key: KeyRound,
  lock: LockKeyhole,
  user: UserRound,
  route: Route,
  smartphone: Smartphone,

  // Actions
  search: Search,
  filter: SlidersHorizontal,
  clearFilters: FilterX,
  add: Plus,
  edit: SquarePen,
  archive: Archive,
  suspend: CircleSlash2,
  activate: CirclePlay,
  refresh: RotateCw,
  approve: Check,
  checkAll: CheckCheck,
  reject: X,
  close: X,
  menu: Menu,
  signOut: LogOut,
  language: Globe2,
  sun: SunMedium,
  moon: MoonStar,
  showPassword: Eye,
  hidePassword: EyeOff,
  collapseLeft: PanelLeftClose,
  expandLeft: PanelLeftOpen,
  collapseRight: PanelRightClose,
  expandRight: PanelRightOpen,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  mail: Mail,
  phone: PhoneCall,
  mapPin: MapPin,
  send: SendHorizontal,
  copy: Copy,
  download: Download,
  wifiOff: WifiOff,

  // Feedback & Status
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
  info: Info,
  clock: Clock3,
} as const satisfies Record<string, LucideIcon>;

export type ShipverseIconName = keyof typeof ShipverseIcons;

export interface AppIconProps extends Omit<LucideProps, 'ref'> {
  name: ShipverseIconName;
  variant?: keyof typeof ICON_SIZES;
  /** Subtle translucent interior tint for active navigation items, KPI cards, and empty states. */
  duotone?: boolean;
}

/**
 * Consistent modern Lucide icon wrapper enforcing SHIPVERSE sizing, stroke, and optional duotone depth.
 */
export function AppIcon({
  name,
  variant = 'action',
  size,
  strokeWidth = ICON_STROKE,
  duotone = false,
  className = '',
  'aria-hidden': ariaHidden = true,
  ...rest
}: AppIconProps) {
  const Component = ShipverseIcons[name];
  return (
    <Component
      size={size ?? ICON_SIZES[variant]}
      strokeWidth={strokeWidth}
      fill={duotone ? 'currentColor' : 'none'}
      fillOpacity={duotone ? 0.14 : undefined}
      aria-hidden={ariaHidden}
      className={`shrink-0 ${className}`.trim()}
      {...rest}
    />
  );
}

/**
 * Distinctive modern SHIPVERSE geometric brand mark — faceted isometric shipping cube
 * with luminous teal-to-sky vector edges on a deep midnight navy squircle.
 * Uses React useId() so multiple logos on one page never collide on gradient IDs.
 */
export function BrandLogo({ size = 28, className = '' }: { size?: number; className?: string }) {
  const rawId = useId();
  const uid = rawId.replace(/:/g, '');
  const bgId = `sv-bg-${uid}`;
  const glowId = `sv-glow-${uid}`;
  const topGradId = `sv-top-${uid}`;
  const leftGradId = `sv-left-${uid}`;
  const rightGradId = `sv-right-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`.trim()}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#091529" />
        </linearGradient>
        <radialGradient id={glowId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(16 9) rotate(90) scale(20)">
          <stop offset="0%" stopColor="#14B8A6" stopOpacity="0.34" />
          <stop offset="60%" stopColor="#0284C7" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={topGradId} x1="7.5" y1="7" x2="24.5" y2="16.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5EEAD4" />
          <stop offset="100%" stopColor="#14B8A6" />
        </linearGradient>
        <linearGradient id={leftGradId} x1="7.5" y1="12" x2="16" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={rightGradId} x1="16" y1="16.5" x2="24.5" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#0D7377" stopOpacity="0.8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8.5" fill={`url(#${bgId})`} />
      <rect width="32" height="32" rx="8.5" fill={`url(#${glowId})`} />
      <rect
        x="0.4"
        y="0.4"
        width="31.2"
        height="31.2"
        rx="8.1"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="0.65"
      />
      {/* Isometric top facet */}
      <path
        d="M16 6.8L24.6 11.65L16 16.5L7.4 11.65L16 6.8Z"
        fill={`url(#${topGradId})`}
      />
      {/* Flush crisp tape / route seam ribbon clipped strictly to top facet */}
      <path
        d="M11.15 9.53L12.65 8.69L21.25 13.54L19.75 14.38L11.15 9.53Z"
        fill="#0F172A"
        fillOpacity="0.22"
      />
      {/* Subtle diagonal specular edge across top facet */}
      <path
        d="M16 6.8L20.3 9.22L11.7 14.07L7.4 11.65L16 6.8Z"
        fill="#FFFFFF"
        fillOpacity="0.16"
      />
      {/* Left facet */}
      <path
        d="M7.4 12.65L15.45 17.15V25.2L7.4 20.65V12.65Z"
        fill={`url(#${leftGradId})`}
      />
      {/* Right facet */}
      <path
        d="M24.6 12.65L16.55 17.15V25.2L24.6 20.65V12.65Z"
        fill={`url(#${rightGradId})`}
      />
      {/* Crisp subtle specular ridge on front-right top edge */}
      <path
        d="M16.55 17.15L24.6 12.65"
        stroke="#99F6E4"
        strokeOpacity="0.55"
        strokeWidth="0.55"
        strokeLinecap="round"
      />
    </svg>
  );
}
