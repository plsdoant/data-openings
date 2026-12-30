"use client";

import React from "react";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/lib/types";
import { WordSelect } from "../controls";
import { StatusMark } from "../plant/Plant";
import { CLOSED, PRESSING } from "./status";

const OPTIONS = APPLICATION_STATUSES.map((s): [string, string] => [s, s]);

export function StatusSelect({
  value,
  label,
  disabled,
  onChange,
}: {
  value: ApplicationStatus;
  label: string;
  disabled?: boolean;
  onChange: (s: ApplicationStatus) => void;
}) {
  return (
    <WordSelect
      className={`status ${CLOSED.includes(value) ? "closed" : PRESSING.includes(value) ? "pressing" : ""}`}
      label={label}
      value={value}
      disabled={disabled}
      options={OPTIONS}
      onChange={(s) => onChange(s as ApplicationStatus)}
    >
      <span className="mark">
        <StatusMark status={value} />
      </span>
      <span className="status-word">{value}</span>
    </WordSelect>
  );
}
