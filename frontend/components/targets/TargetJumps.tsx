import { SectionJumps } from "@/components/SectionJumps";

const TARGET_SECTIONS = [
  { id: "t-hfsv", label: "HFSV" },
  { id: "t-community", label: "Community" },
  { id: "t-multistory", label: "Multi-storey" },
  { id: "t-hydrants", label: "Hydrants" },
  { id: "t-annual", label: "Inspections" },
];

/** Jump buttons for the Targets page on a phone or tablet. */
export function TargetJumps() {
  return <SectionJumps label="Jump to a target" sections={TARGET_SECTIONS} className="-mx-4 -my-2 px-4 md:-mx-8 md:px-8 lg:hidden" />;
}
