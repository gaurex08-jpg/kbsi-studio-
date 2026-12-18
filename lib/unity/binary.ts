export class BinaryReader {
  private view: DataView;
  public readonly bytes: Uint8Array;
  public pos = 0;
  public bigEndian: boolean;

  constructor(data: Uint8Array | ArrayBuffer, bigEndian = false) {
    this.bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    this.view = new DataView(
      this.bytes.buffer,
      this.bytes.byteOffset,
      this.bytes.byteLength
    );
    this.bigEndian = bigEndian;
  }

  get length(): number {
    return this.bytes.byteLength;
  }

  get remaining(): number {
    return this.bytes.byteLength - this.pos;
  }

  seek(offset: number): void {
    this.pos = offset;
  }

  skip(bytes: number): void {
    this.pos += bytes;
  }

  align(alignment = 4): void {
    const mod = this.pos % alignment;
    if (mod !== 0) {
      this.pos += alignment - mod;
    }
  }

  readUInt8(): number {
    const v = this.view.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  readInt8(): number {
    const v = this.view.getInt8(this.pos);
    this.pos += 1;
    return v;
  }

  readBool(): boolean {
    return this.readUInt8() !== 0;
  }

  readUInt16(): number {
    const v = this.view.getUint16(this.pos, !this.bigEndian);
    this.pos += 2;
    return v;
  }

  readInt16(): number {
    const v = this.view.getInt16(this.pos, !this.bigEndian);
    this.pos += 2;
    return v;
  }

  readUInt32(): number {
    const v = this.view.getUint32(this.pos, !this.bigEndian);
    this.pos += 4;
    return v;
  }

  readInt32(): number {
    const v = this.view.getInt32(this.pos, !this.bigEndian);
    this.pos += 4;
    return v;
  }

  readUInt64(): bigint {
    const v = this.view.getBigUint64(this.pos, !this.bigEndian);
    this.pos += 8;
    return v;
  }

  readInt64(): bigint {
    const v = this.view.getBigInt64(this.pos, !this.bigEndian);
    this.pos += 8;
    return v;
  }

  readFloat32(): number {
    const v = this.view.getFloat32(this.pos, !this.bigEndian);
    this.pos += 4;
    return v;
  }

  readFloat64(): number {
    const v = this.view.getFloat64(this.pos, !this.bigEndian);
    this.pos += 8;
    return v;
  }

  readBytes(len: number): Uint8Array {
    const end = Math.min(this.pos + len, this.bytes.byteLength);
    const slice = this.bytes.subarray(this.pos, end);
    this.pos = end;
    return slice;
  }

  readBytesCopy(len: number): Uint8Array {
    return new Uint8Array(this.readBytes(len));
  }

  readFixedString(len: number): string {
    const slice = this.readBytes(len);
    return new TextDecoder("utf-8").decode(slice);
  }

  readCString(maxLen = 4096): string {
    const start = this.pos;
    let end = start;
    while (end < this.bytes.byteLength && end - start < maxLen) {
      if (this.bytes[end] === 0) {
        const str = new TextDecoder("utf-8").decode(this.bytes.subarray(start, end));
        this.pos = end + 1;
        return str;
      }
      end++;
    }
    const str = new TextDecoder("utf-8").decode(this.bytes.subarray(start, end));
    this.pos = end;
    return str;
  }

  readCountStringInt16(): string {
    const len = this.readUInt16();
    if (len === 0) return "";
    return this.readFixedString(len);
  }

  readCountStringInt32(alignAfter = true): string {
    const len = this.readInt32();
    if (len <= 0) {
      if (alignAfter) this.align(4);
      return "";
    }
    const str = this.readFixedString(len);
    if (alignAfter) this.align(4);
    return str;
  }

  readVarUInt(): number {
    let val = 0;
    let shift = 0;
    while (this.pos < this.bytes.byteLength) {
      const b = this.readUInt8();
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    return val >>> 0;
  }

  readVarString(): string {
    const len = this.readVarUInt();
    if (len === 0) return "";
    return this.readFixedString(len);
  }

  readHash128(): string {
    const b = this.readBytes(16);
    let hex = "";
    for (let i = 0; i < b.length; i++) {
      hex += b[i].toString(16).padStart(2, "0");
    }
    return hex;
  }
}

export class BinaryWriter {
  private buf: Uint8Array;
  private view: DataView;
  private _pos = 0;
  private _len = 0;
  public bigEndian: boolean;

  constructor(initialCapacity = 4096, bigEndian = false) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
    this.bigEndian = bigEndian;
  }

  get pos(): number {
    return this._pos;
  }

  get length(): number {
    return this._len;
  }

  seek(offset: number): void {
    this.ensureCapacity(offset);
    this._pos = offset;
    if (this._pos > this._len) this._len = this._pos;
  }

  private ensureCapacity(neededEnd: number): void {
    if (neededEnd <= this.buf.byteLength) return;
    let newCap = this.buf.byteLength * 2;
    while (newCap < neededEnd) newCap *= 2;
    const next = new Uint8Array(newCap);
    next.set(this.buf.subarray(0, this._len));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  private advance(n: number): void {
    this._pos += n;
    if (this._pos > this._len) this._len = this._pos;
  }

  align(alignment = 4): void {
    const mod = this._pos % alignment;
    if (mod !== 0) {
      const pad = alignment - mod;
      this.ensureCapacity(this._pos + pad);
      this.buf.fill(0, this._pos, this._pos + pad);
      this.advance(pad);
    }
  }

  writeUInt8(v: number): void {
    this.ensureCapacity(this._pos + 1);
    this.view.setUint8(this._pos, v & 0xff);
    this.advance(1);
  }

  writeInt8(v: number): void {
    this.ensureCapacity(this._pos + 1);
    this.view.setInt8(this._pos, v);
    this.advance(1);
  }

  writeBool(v: boolean): void {
    this.writeUInt8(v ? 1 : 0);
  }

  writeUInt16(v: number): void {
    this.ensureCapacity(this._pos + 2);
    this.view.setUint16(this._pos, v, !this.bigEndian);
    this.advance(2);
  }

  writeInt16(v: number): void {
    this.ensureCapacity(this._pos + 2);
    this.view.setInt16(this._pos, v, !this.bigEndian);
    this.advance(2);
  }

  writeUInt32(v: number): void {
    this.ensureCapacity(this._pos + 4);
    this.view.setUint32(this._pos, v >>> 0, !this.bigEndian);
    this.advance(4);
  }

  writeInt32(v: number): void {
    this.ensureCapacity(this._pos + 4);
    this.view.setInt32(this._pos, v | 0, !this.bigEndian);
    this.advance(4);
  }

  writeUInt64(v: bigint | number): void {
    this.ensureCapacity(this._pos + 8);
    this.view.setBigUint64(this._pos, BigInt(v), !this.bigEndian);
    this.advance(8);
  }

  writeInt64(v: bigint | number): void {
    this.ensureCapacity(this._pos + 8);
    this.view.setBigInt64(this._pos, BigInt(v), !this.bigEndian);
    this.advance(8);
  }

  writeFloat32(v: number): void {
    this.ensureCapacity(this._pos + 4);
    this.view.setFloat32(this._pos, v, !this.bigEndian);
    this.advance(4);
  }

  writeFloat64(v: number): void {
    this.ensureCapacity(this._pos + 8);
    this.view.setFloat64(this._pos, v, !this.bigEndian);
    this.advance(8);
  }

  writeBytes(data: Uint8Array): void {
    if (data.byteLength === 0) return;
    this.ensureCapacity(this._pos + data.byteLength);
    this.buf.set(data, this._pos);
    this.advance(data.byteLength);
  }

  writeCString(str: string): void {
    const encoded = new TextEncoder().encode(str);
    this.writeBytes(encoded);
    this.writeUInt8(0);
  }

  writeFixedString(str: string): void {
    const encoded = new TextEncoder().encode(str);
    this.writeBytes(encoded);
  }

  writeCountStringInt16(str: string): void {
    const encoded = new TextEncoder().encode(str);
    this.writeUInt16(encoded.byteLength);
    this.writeBytes(encoded);
  }

  writeCountStringInt32(str: string, alignAfter = true): void {
    const encoded = new TextEncoder().encode(str);
    this.writeInt32(encoded.byteLength);
    this.writeBytes(encoded);
    if (alignAfter) this.align(4);
  }

  writeHash128(hex: string): void {
    const clean = (hex || "").replace(/[^0-9a-fA-F]/g, "").padEnd(32, "0");
    for (let i = 0; i < 16; i++) {
      this.writeUInt8(parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0);
    }
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this._len);
  }
}
