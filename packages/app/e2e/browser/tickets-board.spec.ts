import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { seedAgentProfiles } from "../support/helpers/agent-profiles";
import { gotoAppShell } from "../support/helpers/app";
import { seedWorkspace } from "../support/helpers/seed-client";

const PROFILE = {
  id: "agent_profile_ticket_dev",
  name: "Developer",
  provider: "mock",
  model: "ten-second-stream",
};

function column(page: Page, status: string): Locator {
  return page.getByTestId(`ticket-column-${status}`);
}

async function createTicket(page: Page, input: { title: string; assign?: boolean }) {
  await page.getByTestId("tickets-new").click();
  await page.getByTestId("ticket-title").fill(input.title);
  await page.getByTestId("ticket-description").fill(`Please handle: ${input.title}`);
  if (input.assign) {
    await page.getByTestId("ticket-assignee").click();
    await page.getByText(PROFILE.name, { exact: true }).last().click();
  }
  await page.getByTestId("ticket-save").click();
  await expect(page.getByTestId("ticket-form-sheet")).toHaveCount(0);
}

async function dragCard(page: Page, title: string, target: Locator) {
  const card = await page.getByText(title, { exact: true }).boundingBox();
  const drop = await target.boundingBox();
  if (!card || !drop) throw new Error("The board is not laid out");
  await page.mouse.move(card.x + 10, card.y + 5);
  await page.mouse.down();
  await page.mouse.move(card.x + 40, card.y + 20, { steps: 4 });
  await page.mouse.move(drop.x + drop.width / 2, drop.y + drop.height / 2, { steps: 8 });
  await page.mouse.up();
}

test.describe("Tickets board", () => {
  test.describe.configure({ timeout: 180_000 });
  test.use({ viewport: { width: 1920, height: 900 } });

  test("creates, assigns, drags, and answers tickets", async ({ page }, testInfo) => {
    const workspace = await seedWorkspace({ repoPrefix: "tickets-board-" });
    const profiles = await seedAgentProfiles([PROFILE]);
    try {
      await gotoAppShell(page);
      await page.getByTestId("sidebar-tickets").click();
      await expect(page.getByTestId("tickets-empty")).toBeVisible();

      await test.step("the sidebar stays, and can be closed and opened again", async () => {
        const sidebar = page.getByTestId("sidebar-settings");
        // The sidebar and the screen header each have one; only one shows at a time.
        const toggle = page.locator('[data-testid="menu-button"]:visible');
        await expect(sidebar).toBeVisible();
        await toggle.click();
        await expect(sidebar).toBeHidden();
        await toggle.click();
        await expect(sidebar).toBeVisible();
      });

      await createTicket(page, { title: "Write the changelog" });
      await expect(column(page, "backlog")).toContainText("Write the changelog");
      for (const status of ["queued", "in_progress", "blocked", "review", "done"]) {
        await dragCard(page, "Write the changelog", column(page, status));
        await expect(column(page, status)).toContainText("Write the changelog");
      }

      await createTicket(page, { title: "Fix the login", assign: true });
      await expect(column(page, "in_progress")).toContainText("Fix the login");
      await expect(column(page, "in_progress")).toContainText(PROFILE.name);
      await page.screenshot({ path: testInfo.outputPath("board.png") });

      // The mock agent never reports, so Paseo posts its last message for review.
      await expect(column(page, "review")).toContainText("Fix the login", { timeout: 60_000 });
      await column(page, "review")
        .getByRole("button", { name: /Fix the login/ })
        .click();
      const thread = page.getByTestId("ticket-thread");
      const status = page.getByTestId("ticket-status");
      await expect(page.getByTestId("ticket-instruction")).toContainText("Please handle");
      await expect(page.getByTestId("sidebar-settings")).toBeVisible();
      await expect(status).toContainText("Review");
      await thread.getByTestId("ticket-reply").fill("Also cover the logout");
      await page.screenshot({ path: testInfo.outputPath("ticket.png") });
      await thread.getByTestId("ticket-reply-send").click();
      await expect(thread).toContainText("Also cover the logout");
      await expect(page.getByTestId("ticket-running")).toContainText("Running for");

      await page.getByTestId("ticket-activity-toggle").click();
      await expect(page.getByTestId("ticket-activity")).toContainText("Also cover the logout");
      await page.screenshot({ path: testInfo.outputPath("activity.png") });
      await page.getByTestId("ticket-activity-close").click();

      await page.getByTestId("ticket-stop").click();
      await expect(status).toContainText("Blocked");
      await page.getByTestId("ticket-start").click();
      await expect(status).toContainText("In progress");

      await page.getByTestId("header-back").filter({ visible: true }).click();
      await expect(page.getByTestId("ticket-board")).toBeVisible();
      for (const [button, content] of [
        ["tickets-agents", "agent-profiles-page"],
        ["tickets-skills", "library-skills-card"],
      ] as const) {
        await page.getByTestId(button).click();
        await expect(page.getByTestId(content)).toBeVisible();
        await page.getByTestId("header-back").filter({ visible: true }).click();
        await expect(page.getByTestId("ticket-board")).toBeVisible();
      }

      await page
        .getByTestId("ticket-board")
        .getByRole("button", { name: "#2 Fix the login", exact: true })
        .click();
      await page.getByTestId("ticket-open-agent").click();
      await expect(page).toHaveURL(/\/h\//);
    } finally {
      await profiles.restore();
      await workspace.cleanup();
    }
  });
});
