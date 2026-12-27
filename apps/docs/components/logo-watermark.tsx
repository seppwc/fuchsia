import { FuchsiaCubeMark } from "./logo";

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
