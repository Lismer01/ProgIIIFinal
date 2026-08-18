const { test, expect } = require("@playwright/test");

const ADMIN = { email: "admin@fsalon.com", password: "salon356" };

async function loginUI(page, creds) {
  await page.goto("/");
  await page.fill("#login-email", creds.email);
  await page.fill("#login-password", creds.password);
  await page.click("#login-form button[type=submit]");
  await page.waitForSelector("#app-screen:not(.hidden)");
}

test.describe("Interfaz — Login", () => {
  test("los campos de acceso están vacíos por defecto (sin credenciales precargadas)", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#login-email")).toHaveValue("");
    await expect(page.locator("#login-password")).toHaveValue("");
  });

  test("el atajo de administradora cambia el texto pero no llena las credenciales", async ({ page }) => {
    await page.goto("/");
    await page.click("#admin-toggle-btn");
    await expect(page.locator("#login-portal-subtitle")).toHaveText("Portal de Administradora");
    await expect(page.locator("#login-email")).toHaveValue("");
    await expect(page.locator("#admin-toggle-btn")).toHaveText("← Volver al acceso normal");
  });

  test("login exitoso muestra el badge de rol correcto", async ({ page }) => {
    await loginUI(page, ADMIN);
    await expect(page.locator("#user-role-badge")).toHaveText("Administradora");
  });
});

test.describe("Interfaz — Patrón de selección en tabla (HU-06)", () => {
  test("Editar y Eliminar empiezan deshabilitados hasta seleccionar una fila", async ({ page }) => {
    await loginUI(page, ADMIN);
    await page.click('button[data-tab="clientas"]');
    await expect(page.locator("#clienta-editar-btn")).toBeDisabled();
    await expect(page.locator("#clienta-eliminar-btn")).toBeDisabled();

    await page.click("#clientas-table tbody tr:first-child");
    await expect(page.locator("#clienta-editar-btn")).toBeEnabled();
    await expect(page.locator("#clienta-eliminar-btn")).toBeEnabled();
  });

  test("agregar una clienta nueva la muestra en la lista", async ({ page }) => {
    await loginUI(page, ADMIN);
    await page.click('button[data-tab="clientas"]');
    await page.click("#clienta-agregar-btn");
    await page.fill("#f-name", "Clienta UI Test");
    await page.fill("#f-phone", "555-1234");
    await page.click("#modal-save");
    await expect(page.locator("#clientas-table")).toContainText("Clienta UI Test");
  });
});

test.describe("Interfaz — Agenda de citas (HU-01, HU-02)", () => {
  test("agendar una cita desde el formulario la muestra en la agenda del día", async ({ page }) => {
    await loginUI(page, ADMIN);
    await page.click('button[data-tab="citas"]');
    await page.fill("#citas-fecha", "2026-09-10");
    await page.click("#new-cita-btn");
    await page.fill("#f-fecha", "2026-09-10");
    await page.fill("#f-hora", "14:00");
    await page.click("#modal-save");
    await expect(page.locator("#citas-table")).toContainText("14:00");
  });
});

test.describe("Interfaz — Historial por día", () => {
  test("expandir una fila muestra el detalle de las citas de ese día", async ({ page }) => {
    await loginUI(page, ADMIN);
    await page.click('button[data-tab="citas"]');
    await page.click("#new-cita-btn");
    await page.fill("#f-fecha", "2026-09-15");
    await page.fill("#f-hora", "11:00");
    await page.click("#modal-save");

    await page.click('button[data-tab="historial"]');
    await expect(page.locator(".historial-row").first()).toBeVisible();
    await page.click(".historial-row:first-child");
    await expect(page.locator(".historial-detail-table")).toBeVisible();
  });

  test("la fila de totales suma correctamente citas e ingresos del período mostrado", async ({ page }) => {
    await loginUI(page, ADMIN);

    // Dos citas completadas en días distintos, RD$800 cada una (Corte de cabello)
    for (const fecha of ["2026-10-01", "2026-10-02"]) {
      const res = await page.evaluate(async (f) => {
        const r = await fetch("/api/citas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clienta_id: 1, estilista_id: 1, servicio_id: 1, fecha: f, hora_inicio: "09:00" }),
        });
        return r.json();
      }, fecha);
      await page.evaluate(async (id) => {
        await fetch(`/api/citas/${id}/completar`, { method: "POST" });
      }, res.id);
    }

    await page.click('button[data-tab="historial"]');
    await page.fill("#historial-desde", "2026-10-01");
    await page.fill("#historial-hasta", "2026-10-02");
    await page.waitForTimeout(300);

    await expect(page.locator(".historial-total-row")).toContainText("2");
    await expect(page.locator(".historial-total-row")).toContainText("RD$ 1,600");
  });
});