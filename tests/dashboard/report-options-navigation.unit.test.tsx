import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ReportOptions } from "@/app/components/report-options";

vi.mock("@/app/actions/trails/options", () => ({ updateTrailOption: vi.fn() }));

test("report option filters, types, and pagination stay in the trail module", () => {
  render(<ReportOptions
    tenantId="tenant" languages={["en"]} options={[]}
    canCreate={false} canUpdate={false} canDelete={false}
    canReadStatus canReadCondition selectedType="condition"
    query="wet" missingTranslations page={2} pageSize={25} pageCount={3} total={60}
    counts={{ status: 1, condition: 60 }}
  />);

  const types = within(screen.getByRole("navigation", { name: "Report option types" }));
  expect(types.getByRole("link", { name: /statuses/i })).toHaveAttribute(
    "href", "/dashboard?module=trails&organization=tenant&section=report-options&optionType=status&q=wet&missing=1",
  );
  const form = screen.getByRole("button", { name: "Search" }).closest("form");
  expect(form).not.toBeNull();
  expect(new FormData(form!).get("module")).toBe("trails");
  expect(new FormData(form!).get("section")).toBe("report-options");
  expect(screen.getByRole("link", { name: /next/i })).toHaveAttribute(
    "href", "/dashboard?module=trails&organization=tenant&section=report-options&optionType=condition&q=wet&missing=1&page=3",
  );
});
