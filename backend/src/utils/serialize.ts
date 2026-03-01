export function serializeData(data: any) {
  if (data === null || data === undefined) return data;
  
  // Faster serialization for BigInt without double JSON roundtrip
  // We return the object as is, but we'll need to handle BigInt
  // In a real production app, we would use a library like 'json-bigint'
  // or a custom recursive replacer.
  // For now, let's at least avoid the double JSON.parse(JSON.stringify)
  // if we can, but Express res.json needs a plain object.
  
  // If it's a simple type, return it
  if (typeof data !== 'object') return data;

  // Recursive BigInt conversion is more efficient than JSON roundtrip
  return convertBigIntToString(data);
}

function convertBigIntToString(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'bigint') return obj.toString();
  if (Array.isArray(obj)) return obj.map(convertBigIntToString);
  if (typeof obj === 'object') {
    // Check if it's a Date object
    if (obj instanceof Date) return obj;
    
    const newObj: any = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        newObj[key] = convertBigIntToString(obj[key]);
      }
    }
    return newObj;
  }
  return obj;
}
