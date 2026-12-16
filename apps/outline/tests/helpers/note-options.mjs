export async function openNoteOptions(page, { mobile = false, submenu } = {}) {
  const trigger = page.getByRole("button", { name: "Note options", exact: true });
  if (mobile) {
    await trigger.tap();
    const sheet = page.getByRole("dialog", { name: "Note options", exact: true });
    if (submenu) await sheet.getByRole("button", { name: submenu, exact: true }).tap();
    return sheet;
  }

  await trigger.click();
  const menu = page.getByRole("menu", { name: "Note options", exact: true });
  if (!submenu) return menu;
  await menu.getByRole("menuitem", { name: submenu, exact: true }).press("ArrowRight");
  return page.getByRole("menu", { name: submenu, exact: true });
}
