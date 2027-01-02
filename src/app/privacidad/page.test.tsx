import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PrivacyPage from "./page";

describe("Privacy page", () => {
  it("explains Google sign-in, public scores and how to contact the operator", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { name: "Política de privacidad de RápidaMente" })).toBeInTheDocument();
    expect(screen.getByText(/Google nos proporciona el identificador/)).toBeInTheDocument();
    expect(screen.getByText(/ranking público/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "fenomartin6@gmail.com" })[0]).toHaveAttribute("href", "mailto:fenomartin6@gmail.com");
    expect(screen.getByRole("link", { name: /Volver a RápidaMente/ })).toHaveAttribute("href", "/");
  });
});
