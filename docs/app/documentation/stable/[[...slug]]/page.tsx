import { sectionRoute } from "@/components/shared/section";

const route = sectionRoute("documentation/stable");
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
