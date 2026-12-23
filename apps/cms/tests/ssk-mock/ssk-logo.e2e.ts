/**
 * The section "Letterhead logos" of screen UI-10 (issue #251, REQ-080) in a real
 * browser, against the mock generated from the contract (`harness.ts`).
 *
 * The mock keeps no state and checks no session, so a test proves the screen's side
 * of a scenario: what it sends, and what it says about the answer. The pictures are
 * generated; no image file is kept in the repository.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { jpegHeader, pngImage } from "../support/ssk-logo-image";
import { startHarness, type HarnessRequest } from "./harness";
import { expectInView, hold } from "./helpers";

const PATH = "/api/v1/ssk/logos";
const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// The unit and the region logo of the `sskLogoList` example.
const UNIT = ID(102);
const REGION_LOGO = ID(801);
const UNIT_LOGO = ID(802);

/** A PNG that the browser can draw; `length` pads the file behind the picture. */
function png(width: number, height: number, length = 0): Buffer {
  const picture = Buffer.from(pngImage(width, height));

  return Buffer.concat([
    picture,
    Buffer.alloc(Math.max(0, length - picture.length))
  ]);
}

/** A JPEG as the browser writes one. */
async function jpeg(
  page: Page,
  width: number,
  height: number
): Promise<Buffer> {
  const url = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");

      canvas.width = w!;
      canvas.height = h!;

      return canvas.toDataURL("image/jpeg");
    },
    [width, height]
  );

  return Buffer.from(url.split(",")[1]!, "base64");
}

const picked = (buffer: Buffer, name = "logo.png", mimeType = "image/png") => ({
  name,
  mimeType,
  buffer
});

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

async function force(
  page: Page,
  method: string,
  code: string,
  path: string = PATH
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, code }
  });
}

type Place = { unit: unknown; canManage: boolean; logo: unknown };

const logo = (id: string) => ({
  id,
  mediaType: "image/png",
  width: 512,
  height: 512,
  byteSize: 61440,
  uploadedAt: "2027-01-05T03:20:00Z"
});
const unit = (n: number, name: string) => ({
  id: ID(n),
  name,
  orgLevel: "puskesmas",
  letterCode: `PKM-${n - 101}`
});
/** The list as the administrator of the health office gets it. */
const dinas = (regionLogo: unknown = null): Place[] => [
  { unit: null, canManage: true, logo: regionLogo },
  {
    unit: unit(102, "Puskesmas Contoh 1"),
    canManage: false,
    logo: logo(UNIT_LOGO)
  },
  { unit: unit(103, "Puskesmas Contoh 2"), canManage: false, logo: null }
];

async function answerList(page: Page, items: Place[]) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method: "GET",
      path: PATH,
      response: {
        status: 200,
        body: {
          success: true,
          data: { items },
          meta: { correlationId: "corr-mock" }
        }
      }
    }
  });
}

async function requests(page: Page, method: string): Promise<HarnessRequest[]> {
  const log = (await (
    await page.request.get(`${harness.origin}/__harness/log`)
  ).json()) as HarnessRequest[];

  return log.filter(
    (entry) => entry.method === method && entry.path.startsWith(PATH)
  );
}

/** Reads of the list, without the reads of the images. */
const listReads = async (page: Page) =>
  (await requests(page, "GET")).filter((entry) => entry.path === PATH).length;

const rows = (page: Page) => page.locator("#ssk-logo-table tbody tr");
const uploadDialog = (page: Page) => page.locator("#ssk-logo-upload-dialog");
const removeDialog = (page: Page) => page.locator("#ssk-logo-remove-dialog");
const uploadButton = (page: Page, place: string) =>
  page.locator(`[data-ssk-logo-upload="${place}"]`);
const removeButton = (page: Page, place: string) =>
  page.locator(`[data-ssk-logo-remove="${place}"]`);
const file = (page: Page) => page.locator("#ssk-logo-image");
const fileError = (page: Page) => page.locator("#ssk-logo-image-error");
const preview = (page: Page) => page.locator("#ssk-logo-preview img");
const save = (page: Page) => page.locator("#ssk-logo-upload-submit");
const flash = (page: Page) => page.locator("#ssk-logo-flash");
const problem = (page: Page) => page.locator("#ssk-logo-problem");

async function open(page: Page) {
  await page.goto(`${harness.origin}/logos`);
  await expect(page.locator("#ssk-logo-table")).toBeVisible();
}

/** Opens the upload dialog of a place, chooses a valid image and waits for it. */
async function choose(page: Page, place: string, buffer = png(600, 720)) {
  await uploadButton(page, place).click();
  await file(page).setInputFiles(picked(buffer));
  await expect(preview(page)).toBeVisible();
}

/** Presses Save and waits until the picture was checked and is on its way. */
async function saveAndSend(page: Page) {
  const sent = page.waitForRequest((request) => request.method() === "POST");

  await save(page).click();
  await sent;
}

test.describe("UI-10: the places of the letterhead (REQ-080)", () => {
  test("the administrator of a puskesmas sees both logos and manages only their own", async ({
    page
  }) => {
    await open(page);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(
      "Logo kop surat"
    );
    await expect(page.locator("#ssk-logo")).toContainText(
      "Tercetak pada ST dan SPD yang terbit sesudah logo disimpan. Surat yang sudah terbit tidak berubah."
    );
    await expect(page.locator("#ssk-logo-table thead th")).toHaveText([
      "Tempat di kop",
      "Logo",
      "Tindakan"
    ]);
    await expect(rows(page)).toHaveCount(2);

    const region = rows(page).nth(0);

    await expect(region).toContainText("Logo daerah");
    await expect(region).toContainText("Kiri, pada surat semua lembaga");
    await expect(region).toContainText(
      "PNG, 600 x 720 piksel, diunggah 4 Januari 2027"
    );
    await expect(region).toContainText("Diatur admin dinas");
    await expect(region.getByRole("button")).toHaveCount(0);

    const image = region.getByRole("img", { name: "Logo daerah" });

    await expect(image).toHaveAttribute("src", `${PATH}/${REGION_LOGO}/image`);
    // The image is really served and decoded, so the content policy allows it.
    await expect
      .poll(() =>
        image.evaluate((node) => (node as HTMLImageElement).naturalWidth)
      )
      .toBeGreaterThan(0);
    await expect(image).toHaveCSS("object-fit", "contain");
    await expect(image).toHaveCSS("background-color", "rgb(255, 255, 255)");
    expect((await image.boundingBox())!.width).toBeLessThanOrEqual(64);
    expect((await image.boundingBox())!.height).toBeLessThanOrEqual(64);

    const own = rows(page).nth(1);

    await expect(own).toContainText("Puskesmas Contoh 1");
    await expect(own).toContainText("Kanan, pada surat lembaga ini");
    await expect(own).toContainText("Belum ada");
    await expect(own.getByRole("button")).toHaveText(["Unggah"]);
  });

  test("the administrator of the health office manages the region logo and is told who manages the others", async ({
    page
  }) => {
    await answerList(page, dinas(logo(REGION_LOGO)));
    await open(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0).getByRole("button")).toHaveText([
      "Ganti",
      "Lepas"
    ]);
    await expect(rows(page).nth(1)).toContainText("Diatur admin lembaga itu");
    await expect(rows(page).nth(1).getByRole("button")).toHaveCount(0);
    await expect(
      rows(page).nth(1).getByRole("img", { name: "Logo Puskesmas Contoh 1" })
    ).toBeVisible();
    await expect(rows(page).nth(2)).toContainText("Belum ada");
  });

  test("a place without a logo offers only the upload", async ({ page }) => {
    await answerList(page, dinas());
    await open(page);
    await expect(rows(page).nth(0)).toContainText("Belum ada");
    await expect(rows(page).nth(0).getByRole("button")).toHaveText(["Unggah"]);
    await expect(rows(page).nth(0).getByRole("img")).toHaveCount(0);
  });

  test("loading, a failure with a retry, and a refusal are told", async ({
    page
  }) => {
    const release = await hold(page, PATH, "reads");

    await page.request.post(`${harness.origin}/__harness/force`, {
      data: {
        method: "GET",
        path: PATH,
        response: { status: 500, body: "<h1>500</h1>", html: true }
      }
    });
    await page.goto(`${harness.origin}/logos`);
    await expect(page.locator("#ssk-logo-body")).toHaveText("Memuat…");
    release();
    await expect(page.getByRole("alert")).toHaveText(
      "Data tidak dapat dimuat."
    );
    await page.locator("[data-ssk-logo-retry]").click();
    await expect(rows(page)).toHaveCount(2);

    await force(page, "GET", "ACCESS_DENIED");
    await page.reload();
    await expect(page.getByRole("alert")).toHaveText(
      "Anda tidak berwenang melihat data ini."
    );
    await expect(page.locator("[data-ssk-logo-retry]")).toHaveCount(0);
  });
});

test.describe("UI-10: uploading a logo (REQ-080)", () => {
  test("the dialog previews the image and sends it under the type of its content", async ({
    page
  }) => {
    await open(page);
    await uploadButton(page, UNIT).click();
    await expect(uploadDialog(page)).toBeVisible();
    await expect(uploadDialog(page).getByRole("heading")).toHaveText(
      "Logo Puskesmas Contoh 1"
    );
    await expect(page.locator("#ssk-logo-region-note")).toBeHidden();
    await expect(file(page)).toHaveAttribute("accept", "image/png,image/jpeg");
    await expect(file(page)).toBeFocused();
    await expect(uploadDialog(page)).toContainText(
      "PNG atau JPEG, paling besar 1 MB dan 4000 piksel per sisi. PNG berlatar bening paling rapi di kertas."
    );
    // By element: Chromium also gives the file field the role of a button.
    await expect(uploadDialog(page).locator("button")).toHaveText([
      "Batal",
      "Simpan"
    ]);

    // A JPEG with the name and the declared type of a PNG.
    await file(page).setInputFiles(picked(await jpeg(page, 320, 200)));
    await expect(preview(page)).toHaveAttribute(
      "src",
      /^data:image\/jpeg;base64,/
    );
    await expect(page.locator("#ssk-logo-preview")).toContainText(
      "320 x 200 piksel"
    );

    const sent = page.waitForRequest((request) => request.method() === "POST");

    await save(page).click();
    expect((await sent).headers()["content-type"]).toBe("image/jpeg");
    await expect(uploadDialog(page)).toBeHidden();
    await expect(flash(page)).toHaveText(
      "Logo Puskesmas Contoh 1 disimpan. Surat yang terbit mulai sekarang memuatnya."
    );
    await expectInView(flash(page));
    await expect(uploadButton(page, UNIT)).toBeFocused();
    expect(await listReads(page)).toBe(2);

    const [post] = await requests(page, "POST");

    expect(post!.path).toBe(PATH);
    expect(post!.query).toBe(`?place=${UNIT}`);
    expect(post!.idempotencyKey).toBeTruthy();
  });

  test("the region logo is named as such, with a note about its reach", async ({
    page
  }) => {
    await answerList(page, dinas());
    await open(page);
    await choose(page, "region");
    await expect(uploadDialog(page).getByRole("heading")).toHaveText(
      "Logo daerah"
    );
    await expect(page.locator("#ssk-logo-region-note")).toHaveText(
      "Logo ini tercetak pada surat semua lembaga."
    );
    await answerList(page, dinas(logo(REGION_LOGO)));
    await save(page).click();
    await expect(flash(page)).toHaveText(
      "Logo daerah disimpan. Surat yang terbit mulai sekarang memuatnya."
    );
    await expect(uploadButton(page, "region")).toBeFocused();
    await expect(uploadButton(page, "region")).toHaveText("Ganti");
    expect((await requests(page, "POST"))[0]!.query).toBe("?place=region");
  });

  test("an image of exactly 1 MiB and 4000 pixels is sent", async ({
    page
  }) => {
    await open(page);
    await choose(page, UNIT, png(4000, 4000, 1_048_576));
    await save(page).click();
    await expect(uploadDialog(page)).toBeHidden();
    expect(await requests(page, "POST")).toHaveLength(1);
  });

  const webp = Buffer.from(
    "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vv9UAA=",
    "base64"
  );

  for (const [what, buffer, words] of [
    ["above 1 MiB", png(10, 10, 1_048_577), "Gambar melebihi 1 MB."],
    ["an empty file", Buffer.alloc(0), "Pilih berkas gambar."],
    [
      "an SVG named logo.png",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      "Isi berkas bukan PNG atau JPEG."
    ],
    ["a WebP image", webp, "Isi berkas bukan PNG atau JPEG."],
    [
      "a side above 4000 pixels",
      png(4001, 10),
      "Sisi gambar paling panjang 4000 piksel."
    ],
    [
      "a header that cannot be read",
      png(10, 10).subarray(0, 12),
      "Ukuran gambar tidak terbaca dari berkasnya."
    ],
    [
      "a picture with nothing after its header",
      Buffer.from(jpegHeader(320, 200)),
      "Berkas gambar rusak atau tidak lengkap. Pilih berkas lain."
    ],
    [
      "a picture that was cut short",
      png(600, 720).subarray(0, -40),
      "Berkas gambar rusak atau tidak lengkap. Pilih berkas lain."
    ]
  ] as const) {
    test(`${what} is refused when chosen and again when sent`, async ({
      page
    }) => {
      await open(page);
      await uploadButton(page, UNIT).click();
      await file(page).setInputFiles(picked(Buffer.from(buffer)));
      await expect(fileError(page)).toHaveText(words);
      await expect(file(page)).toHaveAttribute("aria-invalid", "true");
      await expect(preview(page)).toHaveCount(0);
      await save(page).click();
      await expect(save(page)).toBeEnabled();
      await expect(fileError(page)).toHaveText(words);
      expect(await requests(page, "POST")).toHaveLength(0);
    });
  }

  test("saving without a file is refused, and a new opening starts clean", async ({
    page
  }) => {
    await open(page);
    await uploadButton(page, UNIT).click();
    await save(page).click();
    await expect(fileError(page)).toHaveText("Pilih berkas gambar.");
    await expect(page.locator("#ssk-logo-upload-summary")).toBeFocused();
    expect(await requests(page, "POST")).toHaveLength(0);

    await file(page).setInputFiles(picked(png(10, 10)));
    await expect(preview(page)).toBeVisible();
    await expect(fileError(page)).toBeHidden();
    await uploadDialog(page).getByRole("button", { name: "Batal" }).click();
    await uploadButton(page, UNIT).click();
    await expect(preview(page)).toHaveCount(0);
    await expect(file(page)).toHaveValue("");
  });

  for (const [code, words, atField] of [
    ["VALIDATION_ERROR", "Sisi gambar paling panjang 4000 piksel.", true],
    ["PAYLOAD_TOO_LARGE", "Gambar melebihi 1 MB.", true],
    ["UNSUPPORTED_FILE", "Isi berkas bukan PNG atau JPEG.", true],
    ["ACCESS_DENIED", "Anda tidak berwenang melakukan tindakan ini.", false],
    ["MFA_ENROLMENT_REQUIRED", "autentikasi dua faktor", false],
    ["NOT_FOUND", "Data tidak ditemukan.", false],
    ["RATE_LIMITED", "Terlalu banyak permintaan.", false],
    ["IDEMPOTENCY_CONFLICT", "Muat ulang lalu coba lagi.", false]
  ] as const) {
    test(`an upload refused by the server (${code}) is worded in the dialog`, async ({
      page
    }) => {
      await open(page);
      await choose(page, UNIT);
      await force(page, "POST", code);
      await save(page).click();
      await expect(
        atField ? fileError(page) : page.locator("#ssk-logo-upload-summary")
      ).toContainText(words);
      await expect(uploadDialog(page)).toBeVisible();
      await expect(save(page)).toBeEnabled();
    });
  }

  test("a refusal of the place gives the reason of the server", async ({
    page
  }) => {
    await open(page);
    await choose(page, UNIT);
    await page.request.post(`${harness.origin}/__harness/force`, {
      data: {
        method: "POST",
        path: PATH,
        response: {
          status: 400,
          body: {
            success: false,
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid fields.",
              details: {
                fields: [{ field: "place", message: "Unit tidak aktif." }]
              }
            },
            meta: { correlationId: "corr-mock" }
          }
        }
      }
    });
    await save(page).click();
    await expect(page.locator("#ssk-logo-upload-summary")).toHaveText(
      "Unit tidak aktif."
    );
    await expect(uploadDialog(page)).toBeVisible();
  });

  test("a dialog closed while its picture is still being checked sends nothing", async ({
    page
  }) => {
    await open(page);
    await choose(page, UNIT);
    // The check of a large picture takes a moment; here it lasts as long as the test asks.
    await page.evaluate(() => {
      const check = window.createImageBitmap.bind(window);
      const goOn = new Promise((resolve) =>
        window.addEventListener("go-on", resolve, { once: true })
      );

      window.createImageBitmap = async (source: ImageBitmapSource) => {
        await goOn;

        return check(source);
      };
    });
    await save(page).click();
    await page.keyboard.press("Escape");
    await expect(uploadDialog(page)).toBeHidden();
    await page.evaluate(() => window.dispatchEvent(new Event("go-on")));
    await expect(save(page)).toBeEnabled();
    expect(await requests(page, "POST")).toHaveLength(0);
    await expect(flash(page)).toBeHidden();
  });

  test("the answer leaves the keyboard where the reader went meanwhile", async ({
    page
  }) => {
    await open(page);
    // Another section of the same page, which this one does not draw again.
    await page.evaluate(() => {
      const other = document.createElement("button");

      other.id = "elsewhere";
      document.getElementById("main")!.append(other);
    });
    await choose(page, UNIT);
    const release = await hold(page, PATH, "reads");

    await save(page).click();
    await expect(uploadDialog(page)).toBeHidden();
    await page.locator("#elsewhere").focus();
    release();
    await expect(flash(page)).toBeVisible();
    await expect(page.locator("#elsewhere")).toBeFocused();
  });

  test("a late success does not close the dialog opened meanwhile for another place", async ({
    page
  }) => {
    await answerList(page, [
      { unit: null, canManage: true, logo: null },
      {
        unit: unit(102, "Puskesmas Contoh 1"),
        canManage: true,
        logo: null
      }
    ]);
    await open(page);
    const release = await hold(page, `${PATH}?*`);

    await choose(page, "region");
    await saveAndSend(page);
    await uploadDialog(page).getByRole("button", { name: "Batal" }).click();
    await uploadButton(page, UNIT).click();
    release();
    await expect(save(page)).toBeEnabled();
    await expect(uploadDialog(page)).toBeVisible();
    await expect(uploadDialog(page).getByRole("heading")).toHaveText(
      "Logo Puskesmas Contoh 1"
    );
    await expect(fileError(page)).toBeHidden();
    // The list was drawn again under this dialog; closing it keeps a place.
    await page.keyboard.press("Escape");
    await expect(uploadButton(page, UNIT)).toBeFocused();
    await expect(flash(page)).toHaveText(
      "Logo daerah disimpan. Surat yang terbit mulai sekarang memuatnya."
    );
  });

  test("a late refusal names its place on the page", async ({ page }) => {
    await open(page);
    const release = await hold(page, `${PATH}?*`);

    await choose(page, UNIT);
    await force(page, "POST", "UNSUPPORTED_FILE");
    await saveAndSend(page);
    await page.keyboard.press("Escape");
    await expect(uploadDialog(page)).toBeHidden();
    release();
    await expect(problem(page)).toHaveText(
      "Logo Puskesmas Contoh 1 tidak disimpan. Isi berkas bukan PNG atau JPEG."
    );
    await expectInView(problem(page));
  });

  test("a refusal that arrives under the dialog of another place waits for it to close", async ({
    page
  }) => {
    await answerList(page, [
      { unit: null, canManage: true, logo: null },
      {
        unit: unit(102, "Puskesmas Contoh 1"),
        canManage: true,
        logo: null
      }
    ]);
    await open(page);
    const release = await hold(page, `${PATH}?*`);

    await choose(page, "region");
    await force(page, "POST", "RATE_LIMITED");
    await saveAndSend(page);
    await page.keyboard.press("Escape");
    await uploadButton(page, UNIT).click();

    const answered = page.waitForResponse(
      (response) => response.request().method() === "POST"
    );

    release();
    await answered;
    await expect(save(page)).toBeEnabled();
    await expect(page.locator("#ssk-logo-upload-summary")).toBeHidden();
    await expect(problem(page)).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(problem(page)).toHaveText(
      "Logo daerah tidak disimpan. Terlalu banyak permintaan. Coba lagi sebentar."
    );
  });

  test("the same file sent again keeps its key until the logo of the place is another", async ({
    page
  }) => {
    await open(page);
    // Every selection is stamped with its own time; pinned here, so that what is
    // chosen twice differs only in the logo it replaces.
    await page.evaluate(() => {
      Object.defineProperty(File.prototype, "lastModified", { get: () => 1 });
    });
    await choose(page, UNIT);
    // Refused: the same request again replays under the same key.
    await force(page, "POST", "RATE_LIMITED");
    await save(page).click();
    await expect(page.locator("#ssk-logo-upload-summary")).toBeVisible();
    await answerList(page, [
      { unit: null, canManage: false, logo: null },
      {
        unit: unit(102, "Puskesmas Contoh 1"),
        canManage: true,
        logo: logo(UNIT_LOGO)
      }
    ]);
    await save(page).click();
    await expect(uploadDialog(page)).toBeHidden();
    await expect(uploadButton(page, UNIT)).toHaveText("Ganti");

    // The same file again, now over another current logo.
    await choose(page, UNIT);
    await save(page).click();
    await expect(uploadDialog(page)).toBeHidden();

    const keys = (await requests(page, "POST")).map(
      (entry) => entry.idempotencyKey
    );

    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  test("a double submit sends one request", async ({ page }) => {
    await open(page);
    await choose(page, UNIT);
    await save(page).dblclick();
    await expect(uploadDialog(page)).toBeHidden();
    expect(await requests(page, "POST")).toHaveLength(1);
  });
});

test.describe("UI-10: taking a logo off (REQ-080)", () => {
  test("the dialog asks, sends the removal and says what became of it", async ({
    page
  }) => {
    await answerList(page, dinas(logo(REGION_LOGO)));
    await open(page);
    await removeButton(page, "region").click();
    await expect(removeDialog(page).getByRole("heading")).toHaveText(
      "Lepas logo daerah?"
    );
    await expect(removeDialog(page)).toContainText(
      "Surat yang terbit sesudah ini tidak memuat logo itu. Surat yang sudah terbit tidak berubah."
    );
    await expect(removeDialog(page).getByRole("button")).toHaveText([
      "Batal",
      "Lepas logo"
    ]);
    await expect(removeDialog(page).locator("input")).toHaveCount(0);
    await answerList(page, dinas());
    await removeDialog(page)
      .getByRole("button", { name: "Lepas logo" })
      .click();
    await expect(removeDialog(page)).toBeHidden();
    await expect(flash(page)).toHaveText("Logo daerah dilepas dari kop.");
    await expectInView(flash(page));
    await expect(uploadButton(page, "region")).toBeFocused();
    await expect(removeButton(page, "region")).toHaveCount(0);

    const [post] = await requests(page, "POST");

    expect(post!.path).toBe(`${PATH}/${REGION_LOGO}/retire`);
    expect(post!.idempotencyKey).toBeTruthy();
  });

  const own = (): Place[] => [
    { unit: null, canManage: false, logo: null },
    {
      unit: unit(102, "Puskesmas Contoh 1"),
      canManage: true,
      logo: logo(UNIT_LOGO)
    }
  ];
  const retire = `${PATH}/${UNIT_LOGO}/retire`;

  test("a logo already replaced is answered by reading the list again", async ({
    page
  }) => {
    await answerList(page, own());
    await open(page);
    await removeButton(page, UNIT).click();
    await expect(removeDialog(page).getByRole("heading")).toHaveText(
      "Lepas logo Puskesmas Contoh 1?"
    );
    await force(page, "POST", "STATE_CONFLICT", retire);
    await removeDialog(page)
      .getByRole("button", { name: "Lepas logo" })
      .click();
    await expect(removeDialog(page)).toBeHidden();
    await expect(problem(page)).toHaveText(
      "Logo ini sudah diganti atau dilepas."
    );
    await expectInView(problem(page));
    expect(await listReads(page)).toBe(2);
  });

  test("another refusal stays in the dialog, or is told on the page once it is closed", async ({
    page
  }) => {
    await answerList(page, own());
    await open(page);
    await removeButton(page, UNIT).click();
    await force(page, "POST", "ACCESS_DENIED", retire);
    await removeDialog(page)
      .getByRole("button", { name: "Lepas logo" })
      .click();
    await expect(page.locator("#ssk-logo-remove-summary")).toContainText(
      "Anda tidak berwenang melakukan tindakan ini."
    );
    await page.keyboard.press("Escape");

    const release = await hold(page, retire);

    await removeButton(page, UNIT).click();
    await expect(page.locator("#ssk-logo-remove-summary")).toBeHidden();
    await force(page, "POST", "NOT_FOUND", retire);
    await removeDialog(page)
      .getByRole("button", { name: "Lepas logo" })
      .click();
    await page.keyboard.press("Escape");
    release();
    await expect(problem(page)).toHaveText(
      "Logo Puskesmas Contoh 1 tidak dilepas. Data tidak ditemukan."
    );
  });
});

for (const width of [1280, 360]) {
  test(`NFR-05: axe and no sideways scroll at ${width} px, list and dialogs`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await answerList(page, dinas(logo(REGION_LOGO)));
    await open(page);

    const check = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();

      expect(violations.map(({ id }) => id)).toEqual([]);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        )
      ).toBeLessThanOrEqual(0);
    };

    await check();
    await uploadButton(page, "region").click();
    await save(page).click();
    await check();
    await file(page).setInputFiles(picked(png(600, 720)));
    await expect(preview(page)).toBeVisible();
    await check();
    await page.keyboard.press("Escape");
    await removeButton(page, "region").click();
    await check();
  });
}

// Rows stack into cards on a narrow screen, so what a reader sees after an action
// is checked at both widths, on a list long enough to scroll.
for (const width of [1280, 360]) {
  test(`at ${width} px the outcome of an upload and of a removal is seen`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 640 });

    const places = (ownLogo: unknown): Place[] => [
      ...dinas(logo(REGION_LOGO)),
      {
        unit: unit(104, "Puskesmas Contoh 3"),
        canManage: true,
        logo: ownLogo
      }
    ];
    const own = ID(104);

    await answerList(page, places(null));
    await open(page);
    await choose(page, own);
    await answerList(page, places(logo(ID(803))));
    await save(page).click();
    await expect(uploadButton(page, own)).toBeFocused();
    await expectInView(flash(page));

    await removeButton(page, own).click();
    await answerList(page, places(null));
    await removeDialog(page)
      .getByRole("button", { name: "Lepas logo" })
      .click();
    await expect(uploadButton(page, own)).toBeFocused();
    await expect(flash(page)).toHaveText(
      "Logo Puskesmas Contoh 3 dilepas dari kop."
    );
    await expectInView(flash(page));
  });
}

// The platform draws every picture as a block of its own. In a card, where the words
// of a cell stand on the right, the logo stayed behind on the left.
for (const [width, side] of [
  [1280, "left"],
  [360, "right"]
] as const) {
  test(`at ${width} px a logo stands on the ${side}, with its words`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await answerList(page, dinas(logo(REGION_LOGO)));
    await open(page);

    const distance = await page
      .getByRole("img", { name: "Logo daerah" })
      .evaluate(
        (picture, edge) =>
          picture.getBoundingClientRect()[edge] -
          picture.parentElement!.getBoundingClientRect()[edge],
        side
      );

    expect(Math.abs(distance)).toBeLessThan(1);
  });
}
