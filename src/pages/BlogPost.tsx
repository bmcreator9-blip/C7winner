import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { supabase } from "@/integrations/supabase/client";
const CasinoLayout = ({ children }: { children: React.ReactNode }) => <>{children}</>;
import { ArrowLeft } from "lucide-react";

interface BlogPostData {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  category: string;
  cover_image_url: string | null;
  published_at: string | null;
  created_at: string;
}

export default function BlogPost() {
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<BlogPostData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    const fetchPost = async () => {
      const { data } = await supabase
        .from("blog_posts")
        .select("*")
        .eq("slug", slug)
        .eq("status", "published")
        .single();
      setPost(data);
      setLoading(false);
    };
    fetchPost();
  }, [slug]);

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "";
    return new Date(dateStr).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  const canonicalUrl = post ? `https://dreamcoin74.com/blog/${post.slug}` : "https://dreamcoin74.com/blog";
  const pageTitle = post ? `${post.title} — DreamX Blog` : "Blog — DreamX";
  const pageDesc = post?.excerpt || "Crypto casino news, strategy guides, and platform updates from DreamX.";

  return (
    <CasinoLayout>
      <Helmet>
        <title>{pageTitle.length > 60 ? pageTitle.slice(0, 57) + "…" : pageTitle}</title>
        <meta name="description" content={pageDesc.slice(0, 160)} />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:title" content={post?.title || "DreamX Blog"} />
        <meta property="og:description" content={pageDesc.slice(0, 160)} />
        <meta property="og:url" content={canonicalUrl} />
        <meta property="og:type" content="article" />
        {post?.cover_image_url && <meta property="og:image" content={post.cover_image_url} />}
        {post && (
          <script type="application/ld+json">{JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Article",
            headline: post.title,
            description: post.excerpt || undefined,
            image: post.cover_image_url || undefined,
            datePublished: post.published_at || post.created_at,
            dateModified: post.published_at || post.created_at,
            articleSection: post.category,
            mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
            publisher: {
              "@type": "Organization",
              name: "DreamX",
              logo: { "@type": "ImageObject", url: "https://storage.googleapis.com/gpt-engineer-file-uploads/FVhwoWE9NNhLSJmTeQevm93lgkZ2/uploads/1762193241978-logo.png" }
            }
          })}</script>
        )}
      </Helmet>
      <div className="min-h-screen" style={{ background: "#0a0a1a" }}>
        {loading ? (
          <div className="max-w-3xl mx-auto px-4 py-12 animate-pulse space-y-6">
            <div className="h-8 bg-white/[0.06] rounded w-3/4" />
            <div className="h-64 bg-white/[0.04] rounded-xl" />
            <div className="space-y-3">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="h-4 bg-white/[0.03] rounded w-full" />
              ))}
            </div>
          </div>
        ) : !post ? (
          <div className="text-center py-20">
            <p className="text-white/30 text-xl">Post not found</p>
            <Link to="/blog" className="text-amber-400 text-sm mt-4 inline-block hover:underline">
              ← Back to Blog
            </Link>
          </div>
        ) : (
          <>
            {/* Hero */}
            {post.cover_image_url && (
              <div className="relative w-full h-64 md:h-96 overflow-hidden">
                <img
                  src={post.cover_image_url}
                  alt={post.title}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a1a] via-[#0a0a1a]/50 to-transparent" />
              </div>
            )}

            <div className="max-w-3xl mx-auto px-4 py-8">
              <Link
                to="/blog"
                className="inline-flex items-center gap-1.5 text-white/30 hover:text-white/60 text-xs mb-6 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Blog
              </Link>

              <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-amber-500/20 text-amber-400">
                {post.category.replace(/-/g, " ")}
              </span>

              <h1 className="text-2xl md:text-4xl font-bold text-white mt-4 leading-tight">
                {post.title}
              </h1>

              <p className="text-white/30 text-xs mt-3">
                Published {formatDate(post.published_at || post.created_at)}
              </p>

              {/* Content */}
              <div className="mt-8 prose prose-invert prose-sm max-w-none text-white/70 leading-relaxed whitespace-pre-wrap">
                {post.content || "No content available."}
              </div>
            </div>
          </>
        )}
      </div>
    </CasinoLayout>
  );
}
