import Image from "next/image";

export default function BrandIdentity() {
  return (
    <>
      <Image className="brand-icon" src="/icon.svg" alt="" width={36} height={36} unoptimized />
      <span>PIXEL GLOBE <span className="brand-accent">RUSH</span></span>
    </>
  );
}
