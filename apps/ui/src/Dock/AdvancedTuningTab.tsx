import { memo, useEffect } from "react";
import type { StartOptions } from "@/types";
import { Range } from "@/components/Inputs";
import { useOptions } from "@/hooks/useOptions";
import { PanelBody, PanelHeader } from "@/Controls/PanelPrimitives";
import { t } from "@/i18n";

/** Every numeric option with a live slider (traffic model and scenario vehicle weight are set elsewhere). */
type NumericOption = Exclude<keyof StartOptions, "trafficModel" | "vehicleWeight">;

const percent = (value: number) => `${Math.round(value * 100)}%`;
const milliseconds = (value: number) => t("{value} ms", { value });

/**
 * Top speed, acceleration and braking are not here: they come from the vehicle
 * type, and the options of those names change nothing that moves.
 */
const sliders: {
  key: NumericOption;
  label: string;
  help: string;
  format: (value: number) => string;
  min: number;
  max: number;
  step: number;
}[] = [
  {
    key: "speedVariation",
    label: t("Speed variation"),
    help: t("How far each vehicle strays from the speed of the road, faster or slower."),
    format: percent,
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    key: "heatZoneSpeedFactor",
    label: t("Speed in heat zones"),
    help: t("Share of the normal speed kept inside a heat zone of medium intensity."),
    format: percent,
    min: 0.1,
    max: 1,
    step: 0.05,
  },
  {
    key: "turnThreshold",
    label: t("Slow down for turns over"),
    help: t("Vehicles brake for a change of direction sharper than this."),
    format: (value) => `${value}°`,
    min: 0,
    max: 180,
    step: 5,
  },
  {
    key: "updateInterval",
    label: t("Update interval"),
    help: t("Time between two steps of the simulation. Shorter is smoother and costs more."),
    format: milliseconds,
    min: 50,
    max: 2000,
    step: 50,
  },
  {
    key: "adapterSyncInterval",
    label: t("Publish interval"),
    help: t("Time between two position reports to the adapter and its sinks."),
    format: milliseconds,
    min: 50,
    max: 10000,
    step: 50,
  },
];

export interface AdvancedTuningTabProps {
  maxSpeedRef: React.MutableRefObject<number>;
}

/** How vehicles drive and how often the simulation reports: live, for every vehicle. */
export default memo(function AdvancedTuningTab({ maxSpeedRef }: AdvancedTuningTabProps) {
  const { options, updateOption } = useOptions(300);

  useEffect(() => {
    maxSpeedRef.current = options.maxSpeed;
  }, [options.maxSpeed, maxSpeedRef]);

  const handleChange = (field: NumericOption) => (value: number) => {
    updateOption(field, value);
  };

  return (
    <>
      <PanelHeader
        title={t("Advanced")}
        subtitle={t("How vehicles drive and how often the simulation reports.")}
      />
      <PanelBody className="gap-4">
        {sliders.map(({ key, ...slider }) => (
          <Range key={key} {...slider} value={options[key]} onChange={handleChange(key)} />
        ))}
        <p className="text-meta text-muted-foreground">
          {t("Top speed and acceleration come with the type of vehicle.")}
        </p>
      </PanelBody>
    </>
  );
});
