import { describe, expect, it } from "vitest";
import { brevoRecipients, isPilot, routeMailRecipients, teamAssignee } from "./digicom-team";

describe("pilotes Digicom", () => {
  it("Geoffrey seul est pilote admin, insensible à la casse", () => {
    expect(isPilot(true, "geoffrey.delabarre@alterna-energie.fr")).toBe(true);
    expect(isPilot(true, "GEOFFREY.DELABARRE@alterna-energie.fr")).toBe(true);
    expect(isPilot(false, "geoffrey.delabarre@alterna-energie.fr")).toBe(false);
    expect(isPilot(true, "MATTHIEU.ROUX@alterna-energie.fr")).toBe(false);
    expect(isPilot(false, "matthieu.roux@alterna-energie.fr")).toBe(false);
    expect(isPilot(true, "charlotte.places@alterna-energie.fr")).toBe(false);
  });
});

describe("retour des mails de pilotage à Geoffrey", () => {
  it("remplace les anciennes copies Matthieu par Geoffrey sans doublon", () => {
    const r = routeMailRecipients(["geoffrey.delabarre@alterna-energie.fr", "a@x.fr"], ["MATTHIEU.ROUX@alterna-energie.fr"]);
    expect(r.to).toEqual(["geoffrey.delabarre@alterna-energie.fr", "a@x.fr"]);
    expect(r.cc).toEqual([]);
  });
  it("ne met pas Geoffrey en copie s'il est déjà destinataire", () => {
    expect(brevoRecipients(["geoffrey.delabarre@alterna-energie.fr"], ["geoffrey.delabarre@alterna-energie.fr"])).toEqual({
      to: [{ email: "geoffrey.delabarre@alterna-energie.fr" }],
    });
  });
  it("met Geoffrey en copie des autres envois", () => {
    expect(brevoRecipients(["a@x.fr"], ["matthieu.roux@alterna-energie.fr"]).cc).toEqual([{ email: "geoffrey.delabarre@alterna-energie.fr" }]);
  });
  it("conserve les mails ordinaires adressés directement à Matthieu", () => {
    expect(brevoRecipients(["matthieu.roux@alterna-energie.fr"])).toEqual({ to: [{ email: "matthieu.roux@alterna-energie.fr" }] });
  });
  it("rattache les anciens responsables de pilotage à Geoffrey", () => {
    expect(teamAssignee("Matthieu")).toBe("Geoffrey");
    expect(teamAssignee("Geoffrey")).toBe("Geoffrey");
    expect(teamAssignee("Marick")).toBe("Marick");
  });
});
