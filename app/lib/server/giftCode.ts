import { randomInt } from "node:crypto";
import { giftCodeAlphabet } from "../giftCode";

export function newGiftCode(): string {
  let code = "";
  for (let index = 0; index < 8; index += 1) code += giftCodeAlphabet[randomInt(giftCodeAlphabet.length)];
  return code;
}
