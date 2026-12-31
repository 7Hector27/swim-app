import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import RemovedSwimmerNotice from "../content/ParentDashboardContent/RemovedSwimmerNotice";

describe("RemovedSwimmerNotice", () => {
  it("stays silent until a swimmer goes away, then takes focus", () => {
    const morgan = { id: "1", firstName: "Morgan" };
    const lily = { id: "2", firstName: "Lily" };
    const { rerender } = render(<RemovedSwimmerNotice swimmers={[morgan, lily]} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    rerender(<RemovedSwimmerNotice swimmers={[lily]} />);
    expect(screen.getByText("Morgan was removed.")).toHaveFocus();
  });
});
