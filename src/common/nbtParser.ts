import { gunzipSync } from 'fflate';

export type NbtTagValue =
  | number
  | bigint
  | string
  | Int8Array
  | Int32Array
  | BigInt64Array
  | NbtTagValue[]
  | NbtCompound;

export interface NbtCompound {
  [key: string]: NbtTagValue;
}

export interface ParsedNbtRoot {
  name: string;
  value: NbtCompound;
  littleEndian: boolean;
}

const TAG_END = 0;
const TAG_BYTE = 1;
const TAG_SHORT = 2;
const TAG_INT = 3;
const TAG_LONG = 4;
const TAG_FLOAT = 5;
const TAG_DOUBLE = 6;
const TAG_BYTE_ARRAY = 7;
const TAG_STRING = 8;
const TAG_LIST = 9;
const TAG_COMPOUND = 10;
const TAG_INT_ARRAY = 11;
const TAG_LONG_ARRAY = 12;

export function maybeDecompressGzip(bytes: Uint8Array): Uint8Array {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      return gunzipSync(bytes);
    } catch (err) {
      throw new Error(
        `Failed to decompress gzipped NBT data: ${err instanceof Error ? err.message : 'corrupt stream'}`,
      );
    }
  }
  return bytes;
}

class NbtReader {
  private view: DataView;
  private bytes: Uint8Array;
  private offset = 0;
  private littleEndian: boolean;
  private decoder = new TextDecoder('utf-8');

  constructor(bytes: Uint8Array, littleEndian: boolean) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.littleEndian = littleEndian;
  }

  private ensure(n: number) {
    if (this.offset + n > this.bytes.byteLength) {
      throw new Error('Unexpected end of NBT file while reading binary data.');
    }
  }

  readByte(): number {
    this.ensure(1);
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readUByte(): number {
    this.ensure(1);
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  readShort(): number {
    this.ensure(2);
    const v = this.view.getInt16(this.offset, this.littleEndian);
    this.offset += 2;
    return v;
  }

  readUShort(): number {
    this.ensure(2);
    const v = this.view.getUint16(this.offset, this.littleEndian);
    this.offset += 2;
    return v;
  }

  readInt(): number {
    this.ensure(4);
    const v = this.view.getInt32(this.offset, this.littleEndian);
    this.offset += 4;
    return v;
  }

  readLong(): bigint {
    this.ensure(8);
    const v = this.view.getBigInt64(this.offset, this.littleEndian);
    this.offset += 8;
    return v;
  }

  readFloat(): number {
    this.ensure(4);
    const v = this.view.getFloat32(this.offset, this.littleEndian);
    this.offset += 4;
    return v;
  }

  readDouble(): number {
    this.ensure(8);
    const v = this.view.getFloat64(this.offset, this.littleEndian);
    this.offset += 8;
    return v;
  }

  readString(): string {
    const len = this.readUShort();
    this.ensure(len);
    const str = this.decoder.decode(this.bytes.subarray(this.offset, this.offset + len));
    this.offset += len;
    return str;
  }

  readPayload(tagType: number): NbtTagValue {
    switch (tagType) {
      case TAG_BYTE:
        return this.readByte();
      case TAG_SHORT:
        return this.readShort();
      case TAG_INT:
        return this.readInt();
      case TAG_LONG:
        return this.readLong();
      case TAG_FLOAT:
        return this.readFloat();
      case TAG_DOUBLE:
        return this.readDouble();
      case TAG_BYTE_ARRAY: {
        const len = this.readInt();
        if (len < 0) throw new Error('Invalid negative NBT byte array length.');
        this.ensure(len);
        const arr = new Int8Array(len);
        for (let i = 0; i < len; i++) {
          arr[i] = this.view.getInt8(this.offset + i);
        }
        this.offset += len;
        return arr;
      }
      case TAG_STRING:
        return this.readString();
      case TAG_LIST: {
        const itemType = this.readUByte();
        const len = this.readInt();
        if (len < 0) throw new Error('Invalid negative NBT list length.');
        const list: NbtTagValue[] = new Array(len);
        for (let i = 0; i < len; i++) {
          list[i] = this.readPayload(itemType);
        }
        return list;
      }
      case TAG_COMPOUND: {
        const compound: NbtCompound = {};
        while (true) {
          const nextType = this.readUByte();
          if (nextType === TAG_END) break;
          const key = this.readString();
          compound[key] = this.readPayload(nextType);
        }
        return compound;
      }
      case TAG_INT_ARRAY: {
        const len = this.readInt();
        if (len < 0) throw new Error('Invalid negative NBT int array length.');
        this.ensure(len * 4);
        const arr = new Int32Array(len);
        for (let i = 0; i < len; i++) {
          arr[i] = this.view.getInt32(this.offset + i * 4, this.littleEndian);
        }
        this.offset += len * 4;
        return arr;
      }
      case TAG_LONG_ARRAY: {
        const len = this.readInt();
        if (len < 0) throw new Error('Invalid negative NBT long array length.');
        this.ensure(len * 8);
        const arr = new BigInt64Array(len);
        for (let i = 0; i < len; i++) {
          arr[i] = this.view.getBigInt64(this.offset + i * 8, this.littleEndian);
        }
        this.offset += len * 8;
        return arr;
      }
      default:
        throw new Error(`Unsupported NBT tag type: ${tagType}`);
    }
  }

  readRoot(): ParsedNbtRoot {
    const rootType = this.readUByte();
    if (rootType !== TAG_COMPOUND) {
      throw new Error(`Invalid NBT root tag type (${rootType}); expected Compound (10).`);
    }
    const name = this.readString();
    const value = this.readPayload(TAG_COMPOUND) as NbtCompound;
    return { name, value, littleEndian: this.littleEndian };
  }
}

export function parseNbt(rawBytes: Uint8Array, littleEndian = false): ParsedNbtRoot {
  const bytes = maybeDecompressGzip(rawBytes);
  if (bytes.byteLength < 3) {
    throw new Error('File is too small to be a valid NBT document.');
  }
  const reader = new NbtReader(bytes, littleEndian);
  return reader.readRoot();
}
