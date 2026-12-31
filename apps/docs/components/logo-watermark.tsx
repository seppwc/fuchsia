import { OnaceaCubeMark } from "./logo";

export function LogoWatermark() {
  return (
    <div className="onacea-bg-watermark" aria-hidden="true">
      <OnaceaCubeMark
        gradientId="onacea-watermark-shade-primary"
        className="onacea-bg-watermark-primary"
      />
      <div className="onacea-bg-watermark-roam-x">
        <div className="onacea-bg-watermark-roam-y">
          <OnaceaCubeMark
            gradientId="onacea-watermark-shade-roam"
            className="onacea-bg-watermark-roam"
          />
        </div>
      </div>
    </div>
  );
}
