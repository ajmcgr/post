import type { CSSProperties } from "react";
import { getBlogGradient } from "@/lib/blogGradients";

interface BlogGradientProps {
  slug: string;
  className?: string;
}

const BlogGradient = ({ slug, className }: BlogGradientProps) => {
  const { backgroundImage } = getBlogGradient(slug);

  return (
    <div
      aria-hidden="true"
      className={className}
      style={{ backgroundImage } as CSSProperties}
    />
  );
};

export default BlogGradient;
