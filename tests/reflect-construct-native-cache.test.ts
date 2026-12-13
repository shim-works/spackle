import { Reflect as ReflectPolyfill } from '../src/modules/install-reflect.js';

/**
 * construct caches whether each target is a built-in. A cached answer must give
 * the same result as a fresh one, on the first call and every call after.
 */
describe('construct with a distinct newTarget', () => {
  it('keeps building exotic objects for a built-in target on repeat calls', () => {
    function SubArray() {}
    SubArray.prototype = Object.create(Array.prototype);
    for (let i = 0; i < 3; i++) {
      const instance = ReflectPolyfill.construct(Array, [3], SubArray);
      expect(Array.isArray(instance)).toBe(true);
      expect(instance.length).toBe(3);
      expect(instance instanceof SubArray).toBe(true);
    }
  });

  it('keeps running an ordinary target on an object made from newTarget.prototype', () => {
    function Parent(this: any, value: number) {
      this.value = value;
      this.sawChildPrototype = this instanceof Child;
    }
    function Child() {}
    Child.prototype = Object.create(Parent.prototype);
    for (let i = 0; i < 3; i++) {
      const instance = ReflectPolyfill.construct(Parent, [i], Child);
      expect(instance.value).toBe(i);
      expect(instance.sawChildPrototype).toBe(true);
    }
  });

  it('keeps each target on its own path when built-in and ordinary targets alternate', () => {
    function Ordinary(this: any) {
      this.isOrdinary = true;
    }
    function NewTarget() {}
    NewTarget.prototype = Object.create(Array.prototype);
    for (let i = 0; i < 2; i++) {
      expect(Array.isArray(ReflectPolyfill.construct(Array, [], NewTarget))).toBe(true);
      const ordinary = ReflectPolyfill.construct(Ordinary, [], NewTarget);
      expect(ordinary.isOrdinary).toBe(true);
      expect(Array.isArray(ordinary)).toBe(false);
    }
  });
});
