import { sectionRoute } from "@/components/shared/section";

const route = sectionRoute("documentation/next");
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
