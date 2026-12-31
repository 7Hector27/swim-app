// The refund policy once listed old sibling rates after the rate card moved.
import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import RefundPolicyContent from "../content/RefundPolicyContent";

it.each([
  "30 minutes: $60",
  "45 minutes: $90",
  "60 minutes: $120",
  "2 swimmers: $160 an hour",
  "3 swimmers: $216 an hour",
  "4 swimmers: $288 an hour",
])("refund policy lists %s", (line) => {
  render(<RefundPolicyContent />);
  expect(screen.getByText(line)).toBeInTheDocument();
});
