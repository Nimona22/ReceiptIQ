import * as THREE from "three";
import { formatJourneyMoney, type JourneyRecord } from "./journey-data";

export type ResolvedJourneyFonts = {
  readonly ui: string;
  readonly heading: string;
};

export function resolveJourneyFonts(element: Element): ResolvedJourneyFonts {
  const targetStyle = window.getComputedStyle(element);
  const rootStyle = window.getComputedStyle(document.documentElement);

  const rawUi =
    targetStyle.getPropertyValue("--font-ui").trim() ||
    rootStyle.getPropertyValue("--font-ui").trim() ||
    targetStyle.fontFamily.trim();

  const rawHeading =
    targetStyle.getPropertyValue("--font-heading").trim() ||
    rootStyle.getPropertyValue("--font-heading").trim() ||
    rawUi;

  return {
    ui: rawUi || "system-ui, -apple-system, sans-serif",
    heading: rawHeading || "system-ui, -apple-system, sans-serif",
  };
}

export class JourneyTextureFactory {
  private readonly textures: THREE.CanvasTexture[] = [];
  private readonly maxAnisotropy: number;
  private readonly fonts: ResolvedJourneyFonts;

  constructor(maxAnisotropy: number, fonts: ResolvedJourneyFonts) {
    this.maxAnisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    this.fonts = fonts;
  }

  private createCanvasTexture(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
  ): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context) {
      draw(context, width, height);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = colorSpace;
    texture.anisotropy = this.maxAnisotropy;
    this.textures.push(texture);
    return texture;
  }

  private drawBox(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
    fill: string | null,
    stroke?: string,
  ): void {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private drawText(
    ctx: CanvasRenderingContext2D,
    value: string,
    x: number,
    y: number,
    size: number,
    color = "#103d30",
    weight = 500,
    role: "ui" | "heading" = "ui",
  ): void {
    const ink = color === "#596d5d" ? "#183c2b" : color;
    const family = role === "heading" ? this.fonts.heading : this.fonts.ui;
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.fillStyle = ink;
    ctx.fillText(value, x, y);
  }

  private drawLine(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    toX: number,
    toY: number,
    color = "#103d3024",
    width = 2,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(toX, toY);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  private drawBrand(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale = 1,
    color = "#103d30",
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    const glyph = new Path2D(
      "M4 2h18l9 9v8c0 4-2 7-6 8l6 7H20l-6-8h-2v8H4zm8 8v9h7a4.5 4.5 0 0 0 0-9z",
    );
    ctx.fillStyle = color;
    ctx.fill(glyph, "evenodd");
    ctx.fillStyle = "#ff8068";
    ctx.fill(new Path2D("M23 1h10v10z"));
    ctx.restore();
  }

  createGrainTexture(): THREE.CanvasTexture {
    const texture = this.createCanvasTexture(
      256,
      256,
      (ctx, w, h) => {
        const image = ctx.createImageData(w, h);
        let seed = 1729;
        for (let index = 0; index < image.data.length; index += 4) {
          seed = (seed * 16807) % 2147483647;
          const tone = 150 + (seed % 70);
          image.data[index] = tone;
          image.data[index + 1] = tone;
          image.data[index + 2] = tone;
          image.data[index + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
      },
      THREE.NoColorSpace,
    );
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(5, 5);
    return texture;
  }

  createReceiptTexture(record: JourneyRecord, confirmed = false): THREE.CanvasTexture {
    return this.createCanvasTexture(1024, 1664, (ctx, w, h) => {
      ctx.fillStyle = "#fffdf7";
      ctx.fillRect(0, 0, w, h);
      this.drawBrand(ctx, 82, 84, 1.75);
      this.drawText(ctx, "ReceiptIQ", 159, 139, 52, "#103d30", 600, "heading");
      this.drawLine(ctx, 85, 191, 939, 191, "#103d3038");
      this.drawText(ctx, "Payment record", 85, 252, 34, "#596d5d");
      this.drawText(ctx, "ETB", 85, 351, 30, "#596d5d");
      this.drawText(
        ctx,
        formatJourneyMoney(record.amountMinor),
        85,
        478,
        116,
        "#103d30",
        500,
        "heading",
      );
      this.drawText(ctx, record.label, 85, 553, 35, "#103d30", 500);
      this.drawLine(ctx, 85, 611, 939, 611);
      this.drawText(ctx, "Transaction reference", 85, 682, 32, "#596d5d");
      this.drawText(ctx, record.reference, 85, 741, 46, "#103d30", 500);
      if (confirmed) {
        ctx.save();
        ctx.translate(512, 921);
        ctx.rotate(-0.06);
        this.drawBox(ctx, -432, -91, 864, 182, 11, "#e4eedf", "#245134");
        ctx.textAlign = "center";
        this.drawText(ctx, "Manually confirmed", 0, -4, 60, "#245134", 600, "heading");
        this.drawText(ctx, "Illustrative merchant decision", 0, 55, 27, "#245134");
        ctx.restore();
      } else {
        this.drawText(ctx, "Submitted for merchant review", 85, 841, 28, "#596d5d");
        this.drawBox(ctx, 85, 880, 385, 74, 12, "#f8edcf", "#e7d9b2");
        this.drawText(ctx, "Pending review", 113, 927, 29, "#734408", 500);
      }
      this.drawLine(ctx, 85, 1042, 939, 1042);
      this.drawText(ctx, "Keep the whole story.", 85, 1120, 34, "#103d30", 500, "heading");
      this.drawText(ctx, "Reference. Evidence. Decision.", 85, 1174, 26, "#596d5d");
      ctx.setLineDash([5, 10]);
      this.drawLine(ctx, 85, 1397, 939, 1397, "#103d3040");
      ctx.setLineDash([]);
      this.drawText(ctx, "Fictional illustration", 85, 1463, 25, "#596d5d");
      this.drawText(ctx, "Example only; not saved.", 85, 1505, 23, "#596d5d");
      // Visual print motif only; deliberately not a scannable payment code.
      for (let n = 0; n < 38; n += 1) {
        ctx.fillStyle = "#103d30";
        ctx.fillRect(695 + n * 5, 1445, n % 3 ? 2 : 3, 48 - (n % 4) * 4);
      }
    });
  }

  createCoverTexture(): THREE.CanvasTexture {
    return this.createCanvasTexture(1536, 1152, (ctx, w, h) => {
      ctx.fillStyle = "#194b3a";
      ctx.fillRect(0, 0, w, h);
      this.drawBox(ctx, 42, 42, w - 84, h - 84, 31, null, "#cad9bc30");
      this.drawBox(ctx, 57, 57, w - 114, h - 114, 24, null, "#cad9bc14");
      ctx.save();
      ctx.translate(w / 2, 355);
      ctx.textAlign = "center";
      this.drawText(ctx, "ReceiptIQ", 0, 155, 130, "#d3ddbf", 500, "heading");
      this.drawText(ctx, "Merchant ledger", 0, 239, 36, "#c0cfb0");
      ctx.restore();
      this.drawLine(ctx, 540, 720, 996, 720, "#cad9bc42");
      ctx.textAlign = "center";
      this.drawText(ctx, "Every decision, kept.", w / 2, 935, 31, "#c0cfb0");
      this.drawText(ctx, "Fictional record collection", w / 2, 995, 23, "#a4bca0");
    });
  }

  createInsideCoverTexture(): THREE.CanvasTexture {
    return this.createCanvasTexture(1024, 768, (ctx, w, h) => {
      ctx.fillStyle = "#e8e4ce";
      ctx.fillRect(0, 0, w, h);
      this.drawBox(ctx, 54, 54, w - 108, h - 108, 13, null, "#103d3038");
      ctx.textAlign = "center";
      this.drawText(ctx, "One connected", w / 2, 330, 64, "#365441", 500, "heading");
      this.drawText(ctx, "paper trail.", w / 2, 410, 64, "#365441", 500, "heading");
      this.drawText(ctx, "Reference / receipt / decision", w / 2, 575, 24, "#596d5d");
    });
  }

  createLedgerTexture(): THREE.CanvasTexture {
    return this.createCanvasTexture(1536, 1152, (ctx, w, h) => {
      ctx.fillStyle = "#fff9ed";
      ctx.fillRect(0, 0, w, h);
      this.drawBrand(ctx, 81, 74, 1.4);
      this.drawText(ctx, "A picture of the records.", 155, 126, 51, "#103d30", 500, "heading");
      this.drawText(ctx, "Illustrative cumulative income", 81, 193, 26, "#596d5d");
      for (let row = 0; row < 8; row += 1) {
        this.drawLine(ctx, 80, 293 + row * 82, 1456, 293 + row * 82, "#103d3019", 1.4);
      }
      for (let column = 0; column < 3; column += 1) {
        this.drawLine(ctx, 286 + column * 400, 293, 286 + column * 400, 950, "#103d300c", 1.2);
      }
      this.drawText(ctx, "500", 285, 1034, 36, "#103d30", 500);
      this.drawText(ctx, "950", 686, 1034, 36, "#103d30", 500);
      this.drawText(ctx, "1,250", 1083, 1034, 36, "#103d30", 500);
      this.drawText(ctx, "ETB / fictional, manually confirmed examples", 81, 1101, 23, "#596d5d");
    });
  }

  createStampMarkTexture(): THREE.CanvasTexture {
    return this.createCanvasTexture(1024, 300, (ctx, w, h) => {
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-0.06);
      this.drawBox(ctx, -445, -91, 890, 182, 11, "#e4eedf", "#245134");
      ctx.textAlign = "center";
      this.drawText(ctx, "Manually confirmed", 0, -4, 66, "#245134", 600, "heading");
      this.drawText(ctx, "Illustrative merchant decision", 0, 60, 29, "#245134");
    });
  }

  createBarLabelTexture(value: string, subtext: string, light = true): THREE.CanvasTexture {
    return this.createCanvasTexture(512, 256, (ctx, w, h) => {
      ctx.fillStyle = light ? "#fff9ed" : "#194b3a";
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = "center";
      this.drawText(ctx, value, w / 2, 135, 73, light ? "#103d30" : "#fff9ed", 500, "heading");
      if (subtext) {
        this.drawText(ctx, subtext, w / 2, 197, 23, light ? "#526958" : "#c8ddd2");
      }
    });
  }

  dispose(): void {
    for (const texture of this.textures) {
      texture.dispose();
    }
    this.textures.length = 0;
  }
}
