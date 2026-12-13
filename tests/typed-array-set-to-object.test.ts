import { createSetWithToObject } from '../src/modules/install-typed-array.js';

/**
 * The set that installs where the native one is right apart from ToObject on a
 * primitive source (Chrome 41). Modern hosts never install it, so it runs here
 * over a stand-in for Chrome 41's native set: one that throws on a primitive
 * source and throws TypeError, not RangeError, for a negative offset.
 */
const createChrome41Set = () => {
  const calls: any[][] = [];
  const nativeSet = function (this: any, source: any, offset: any) {
    calls.push([source, offset]);
    const isObjectSource = source !== null && (typeof source === 'object' || typeof source === 'function');
    if (!isObjectSource) {
      throw new TypeError('invalid_argument');
    }
    if (offset < 0) {
      throw new TypeError('Start offset is negative');
    }
    return Uint8Array.prototype.set.call(this, source, offset);
  };
  return { calls, set: createSetWithToObject(nativeSet) };
};

describe('primitive sources', () => {
  it('converts them with ToObject before the native copies', () => {
    const { set } = createChrome41Set();
    const target = new Int8Array(2);
    set.call(target, 1);
    set.call(target, '2', 1);
    expect(Array.from(target)).toEqual([0, 2]);
  });

  it('leaves null and undefined to the native, which throws TypeError', () => {
    const { set } = createChrome41Set();
    expect(() => set.call(new Uint8Array(2), null)).toThrow(TypeError);
    expect(() => set.call(new Uint8Array(2), undefined)).toThrow(TypeError);
  });
});

describe('object sources', () => {
  it('hands arrays and typed arrays to the native unchanged', () => {
    const { calls, set } = createChrome41Set();
    const target = new Float32Array(4);
    const typedSource = new Float32Array([1.5, 2.5]);
    const arraySource = [7];
    set.call(target, typedSource, 2);
    set.call(target, arraySource);
    expect(calls[0][0]).toBe(typedSource);
    expect(calls[1][0]).toBe(arraySource);
    expect(Array.from(target)).toEqual([7, 0, 1.5, 2.5]);
  });

  it('copies an overlapping view of the same buffer as if through a temporary', () => {
    const { set } = createChrome41Set();
    const target = new Uint8Array([1, 2, 3, 4]);
    set.call(target, target.subarray(0, 3), 1);
    expect(Array.from(target)).toEqual([1, 1, 2, 3]);
  });
});

describe('offset', () => {
  it('throws RangeError for a negative offset before reaching the native', () => {
    const { calls, set } = createChrome41Set();
    expect(() => set.call(new Uint8Array(2), [1], -1)).toThrow(RangeError);
    expect(calls.length).toBe(0);
  });

  it('truncates fractions and reads NaN as 0', () => {
    const { set } = createChrome41Set();
    const target = new Uint8Array(3);
    set.call(target, [9], 1.7);
    set.call(target, [8], NaN);
    expect(Array.from(target)).toEqual([8, 9, 0]);
  });

  it('leaves a source that does not fit to the native', () => {
    const { set } = createChrome41Set();
    expect(() => set.call(new Uint8Array(2), [1, 2, 3])).toThrow(RangeError);
  });
});

describe('shape', () => {
  it('has the spec name and length', () => {
    const { set } = createChrome41Set();
    expect(set.name).toBe('set');
    expect(set.length).toBe(1);
  });
});
