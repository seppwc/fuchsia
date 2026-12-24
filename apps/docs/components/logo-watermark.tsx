function FuchsiaCubeMark({
  gradientId,
  className,
}: {
  gradientId: string;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="6 0 170 174"
      fill="none"
      className={className}
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="0"
          y1="12"
          x2="0"
          y2="162"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#6B0A55" stopOpacity=".3" />
        </linearGradient>
      </defs>
      <g strokeWidth=".8" strokeLinejoin="round">
        <path
          fill="#FF7BEF"
          stroke="#FF7BEF"
          d="M90.125 12l34.063 18.75L90.125 49.5 56.0625 30.75 90.125 12z"
        />
        <path
          fill="#FF55EA"
          stroke="#FF55EA"
          d="M56.0625 30.75L90.125 49.5 56.0625 68.25 22 49.5l34.0625-18.75zM124.187 30.75L158.25 49.5l-34.063 18.75L90.125 49.5l34.062-18.75z"
        />
        <path
          fill="#FF3FE6"
          stroke="#FF3FE6"
          d="M90.125 49.5l34.063 18.75L90.125 87 56.0625 68.25 90.125 49.5zM124.188 68.25L158.25 87V49.5l-34.062 18.75zM56.0625 68.25L22 49.5V87l34.0625-18.75z"
        />
        <path
          fill="#FF2BE6"
          stroke="#FF2BE6"
          d="M124.187 68.25L158.25 87l-34.063 18.75L90.125 87l34.062-18.75zM56.0625 68.25L90.125 87l-34.0625 18.75L22 87l34.0625-18.75z"
        />
        <path
          fill="#F01EDC"
          stroke="#F01EDC"
          d="M90.125 87l34.063 18.75-34.063 18.75-34.0625-18.75L90.125 87zM124.188 105.75l34.062 18.75V87l-34.062 18.75zM56.0625 105.75L22 87v37.5l34.0625-18.75z"
        />
        <path
          fill="#D818C4"
          stroke="#D818C4"
          d="M124.187 105.75l34.063 18.75-34.063 18.75-34.062-18.75 34.062-18.75zM56.0625 105.75L90.125 124.5l-34.0625 18.75L22 124.5l34.0625-18.75z"
        />
        <path
          fill="#B0158F"
          stroke="#B0158F"
          d="M90.125 124.5l34.063 18.75L90.125 162l-34.0625-18.75L90.125 124.5z"
        />
      </g>
      <path
        fill={`url(#${gradientId})`}
        d="M90.125 12L158.25 49.5V124.5L90.125 162 22 124.5V49.5z"
      />
    </svg>
  );
}

export function LogoWatermark() {
  return (
    <div className="fuchsia-bg-watermark" aria-hidden="true">
      <FuchsiaCubeMark
        gradientId="fuchsia-watermark-shade-primary"
        className="fuchsia-bg-watermark-primary"
      />
      <div className="fuchsia-bg-watermark-roam-x">
        <div className="fuchsia-bg-watermark-roam-y">
          <FuchsiaCubeMark
            gradientId="fuchsia-watermark-shade-roam"
            className="fuchsia-bg-watermark-roam"
          />
        </div>
      </div>
    </div>
  );
}
