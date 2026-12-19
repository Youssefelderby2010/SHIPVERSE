import type { LucideIcon, LucideProps } from 'lucide-react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Ban,
  Bell,
  Building2,
  ChartNoAxesCombined,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Contact,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FilterX,
  GitBranch,
  Globe,
  Info,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Route,
  ScrollText,
  Search,
  Send,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Store,
  Sun,
  Tag,
  Truck,
  Undo2,
  User,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';

/**
 * Standardized SHIPVERSE iconography constants.
 * Exclusively uses stroke-based Lucide Icons across the entire application.
 */
export const ICON_STROKE = 1.85;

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
 * No unused or fictional module icons are rendered in navigation.
 */
export const ShipverseIcons = {
  // Modules
  dashboard: LayoutDashboard,
  companies: Building2,
  requests: ClipboardList,
  subscriptions: CreditCard,
  analytics: ChartNoAxesCombined,
  audit: ScrollText,
  profile: Building2,
  branches: GitBranch,
  users: Users,
  couriers: Truck,
  shipments: Package,
  merchants: Store,
  customers: Contact,
  pricing: Tag,
  finance: Wallet,
  returns: Undo2,
  complaints: MessageSquare,
  notifications: Bell,
  security: ShieldCheck,
  shield: Shield,
  key: KeyRound,
  lock: Lock,
  user: User,
  route: Route,
  smartphone: Smartphone,

  // Actions
  search: Search,
  filter: SlidersHorizontal,
  clearFilters: FilterX,
  add: Plus,
  edit: Pencil,
  archive: Archive,
  suspend: Ban,
  activate: Play,
  refresh: RefreshCw,
  approve: Check,
  checkAll: CheckCheck,
  reject: X,
  close: X,
  menu: Menu,
  signOut: LogOut,
  language: Globe,
  sun: Sun,
  moon: Moon,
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
  phone: Phone,
  mapPin: MapPin,
  send: Send,
  copy: Copy,
  download: Download,
  wifiOff: WifiOff,

  // Feedback & Status
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  info: Info,
  clock: Clock,
} as const satisfies Record<string, LucideIcon>;

export type ShipverseIconName = keyof typeof ShipverseIcons;

export interface AppIconProps extends Omit<LucideProps, 'ref'> {
  name: ShipverseIconName;
  variant?: keyof typeof ICON_SIZES;
}

/**
 * Consistent stroke-based Lucide icon wrapper enforcing SHIPVERSE sizing & stroke discipline.
 */
export function AppIcon({
  name,
  variant = 'action',
  size,
  strokeWidth = ICON_STROKE,
  className = '',
  'aria-hidden': ariaHidden = true,
  ...rest
}: AppIconProps) {
  const Component = ShipverseIcons[name];
  return (
    <Component
      size={size ?? ICON_SIZES[variant]}
      strokeWidth={strokeWidth}
      aria-hidden={ariaHidden}
      className={`shrink-0 ${className}`.trim()}
      {...rest}
    />
  );
}

/**
 * Distinctive SHIPVERSE geometric brand mark — interlocking isometric dispatch vector.
 * Uses semantic theme-aware SVG colors (navy/blue/teal) with zero external image dependencies.
 */
export function BrandLogo({ size = 28, className = '' }: { size?: number; className?: string }) {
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
      <rect width="32" height="32" rx="8" fill="#0F172A" />
      <path
        d="M8 12.25L16 7.5L24 12.25L16 17L8 12.25Z"
        stroke="#2DD4BF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M8 16.75L16 21.5L24 16.75"
        stroke="#38BDF8"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 21.75L16 24.75L21 21.75"
        stroke="#94A3B8"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
