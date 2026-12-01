/* ============================================================
   CONFIGURAÇÃO DO SUPABASE
   Único arquivo que muda se o projeto Supabase for trocado.

   SUPABASE_URL    endereço do projeto, https://<ref>.supabase.co
                   sem /rest/v1/ no final.
   SUPABASE_CHAVE  a chave publicável (sb_publishable_...). Pode
                   ficar no site: quem protege os dados é o login
                   e as regras de acesso (RLS) do banco.
                   Nunca use aqui a chave secret nem a service_role.
   ============================================================ */
window.VN_CONFIG = {
  SUPABASE_URL:   "https://mouphzazqsikbeibgqyh.supabase.co",
  SUPABASE_CHAVE: "sb_publishable_gmsv9MVlXotqi4Z1cdam4Q_SqQJkNVW"
};
