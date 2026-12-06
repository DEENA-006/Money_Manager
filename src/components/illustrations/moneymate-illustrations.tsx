import * as React from "react";

/**
 * Original minimal Money Manager brand emblem.
 * Uses semantic theme CSS variables so it adapts smoothly across Green and Gold palettes.
 */
export function BrandLogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" aria-hidden="true" className={className}>
      <rect width="40" height="40" rx="11" fill="var(--primary)" />
      <rect
        x="2.5"
        y="2.5"
        width="35"
        height="35"
        rx="9"
        stroke="var(--primary-foreground)"
        strokeOpacity="0.22"
        strokeWidth="1.2"
      />
      <path
        d="M11 25V16.2c0-1 1.2-1.5 1.9-.8L20 22.3l7.1-6.9c.7-.7 1.9-.2 1.9.8V25"
        stroke="var(--primary-foreground)"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="12" r="2.6" fill="var(--accent)" />
    </svg>
  );
}

/**
 * Complete, full-canopy potted money plant and stacked gold coins illustration for the sidebar footer.
 */
export function PlantCoinsIllustration({
  className = "h-32 w-44",
}: {
  className?: string;
}) {
  return (
    <svg viewBox="0 0 200 156" fill="none" aria-hidden="true" className={className}>
      {/* Ground shadow */}
      <ellipse cx="96" cy="141" rx="74" ry="8" fill="var(--border)" fillOpacity="0.7" />

      {/* Rich stems curving naturally from the soil mound */}
      <path
        d="M72 86C68 62 60 44 48 34M74 86C74 56 76 32 80 18M76 86C82 60 92 40 106 32M71 86C62 68 50 58 34 56M79 86C90 70 102 62 114 60"
        stroke="var(--primary)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />

      {/* Lush back foliage */}
      <path
        d="M49 35C36 22 25 22 20 33C29 44 41 44 49 35Z"
        fill="var(--primary)"
        fillOpacity="0.78"
      />
      <path
        d="M104 33C117 20 128 21 132 32C123 42 111 42 104 33Z"
        fill="var(--primary)"
        fillOpacity="0.82"
      />

      {/* Left lower spreading leaf */}
      <path
        d="M44 58C29 48 16 51 12 63C23 73 36 70 44 58Z"
        fill="var(--income)"
        fillOpacity="0.88"
      />
      <path
        d="M42 58C31 58 22 60 15 62"
        stroke="var(--accent)"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Right lower leaf */}
      <path
        d="M98 63C111 52 124 53 128 64C118 75 106 73 98 63Z"
        fill="var(--income)"
        fillOpacity="0.9"
      />
      <path
        d="M100 63C110 62 118 62 125 63"
        stroke="var(--accent)"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Mid left & mid right fuller leaves */}
      <path
        d="M66 56C51 42 36 42 30 53C41 64 56 64 66 56Z"
        fill="var(--primary)"
        fillOpacity="0.94"
      />
      <path
        d="M63 55C50 53 40 52 34 53"
        stroke="var(--accent)"
        strokeOpacity="0.5"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path d="M84 54C98 40 113 40 118 51C107 62 93 62 84 54Z" fill="var(--primary)" />
      <path
        d="M87 53C99 51 108 51 114 52"
        stroke="var(--accent)"
        strokeOpacity="0.5"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Top crown sprouting leaves */}
      <path d="M78 21C72 9 79 4 86 9C90 16 86 24 78 21Z" fill="var(--income)" />
      <path d="M74 39C62 24 62 14 71 10C80 18 81 30 74 39Z" fill="var(--primary)" />
      <path
        d="M77 42C86 25 97 21 104 28C100 39 88 45 77 42Z"
        fill="var(--income)"
        fillOpacity="0.95"
      />

      {/* Soil rim & organic mound */}
      <ellipse
        cx="75"
        cy="86"
        rx="28"
        ry="7"
        fill="var(--muted-foreground)"
        fillOpacity="0.45"
      />
      <path
        d="M52 86C58 78 92 78 98 86Z"
        fill="var(--muted-foreground)"
        fillOpacity="0.65"
      />

      {/* Full sculpted ceramic pot */}
      <path
        d="M44 91H106L98.5 133C97.8 137.5 93.8 141 89.2 141H60.8C56.2 141 52.2 137.5 51.5 133L44 91Z"
        fill="var(--card)"
        stroke="var(--border)"
        strokeWidth="2.2"
      />
      {/* Pot subtle highlight band */}
      <path
        d="M54 96L59 135"
        stroke="var(--accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
      {/* Pot upper collar */}
      <rect
        x="40"
        y="83"
        width="70"
        height="11"
        rx="5.5"
        fill="var(--surface-elevated)"
        stroke="var(--border)"
        strokeWidth="2"
      />

      {/* Full Tall Stack of Gold Coins */}
      <g>
        <ellipse cx="132" cy="135" rx="20" ry="5.5" fill="var(--gold-deep)" />
        <rect
          x="112"
          y="102"
          width="40"
          height="33"
          rx="4"
          fill="var(--gold)"
          stroke="var(--gold-deep)"
          strokeWidth="1.5"
        />
        <path
          d="M112 110C119 113.5 145 113.5 152 110M112 118C119 121.5 145 121.5 152 118M112 126C119 129.5 145 129.5 152 126"
          stroke="var(--gold-deep)"
          strokeWidth="1.3"
        />
        <ellipse
          cx="132"
          cy="102"
          rx="20"
          ry="5.5"
          fill="var(--gold-light)"
          stroke="var(--gold-deep)"
          strokeWidth="1.4"
        />
        <ellipse
          cx="132"
          cy="102"
          rx="13"
          ry="3"
          stroke="var(--gold-deep)"
          strokeOpacity="0.45"
          strokeWidth="1"
        />
      </g>

      {/* Secondary Front Coin Stack */}
      <g>
        <ellipse cx="162" cy="137" rx="16" ry="4.5" fill="var(--gold-deep)" />
        <rect
          x="146"
          y="119"
          width="32"
          height="18"
          rx="3.5"
          fill="var(--gold)"
          stroke="var(--gold-deep)"
          strokeWidth="1.4"
        />
        <path
          d="M146 125C152 128 172 128 178 125M146 131C152 134 172 134 178 131"
          stroke="var(--gold-deep)"
          strokeWidth="1.2"
        />
        <ellipse
          cx="162"
          cy="119"
          rx="16"
          ry="4.5"
          fill="var(--gold-light)"
          stroke="var(--gold-deep)"
          strokeWidth="1.3"
        />
      </g>

      {/* Loose Resting Coin in Foreground */}
      <g>
        <ellipse
          cx="104"
          cy="141"
          rx="13"
          ry="4"
          fill="var(--gold)"
          stroke="var(--gold-deep)"
          strokeWidth="1.2"
        />
        <ellipse
          cx="104"
          cy="139"
          rx="13"
          ry="4"
          fill="var(--gold-light)"
          stroke="var(--gold-deep)"
          strokeWidth="1.2"
        />
      </g>
    </svg>
  );
}
