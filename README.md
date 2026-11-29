<div align="center">

  <img src="assets/favicon.png" alt="Portal Clínica" width="80" />

  # Portal de Gestão Clínica

  Sistema web interno para gestão de clínicas: caixa, comissões, exames, NPS e orçamentos.

  [![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)](https://developer.mozilla.org/pt-BR/docs/Web/HTML)
  [![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)](https://developer.mozilla.org/pt-BR/docs/Web/CSS)
  [![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/pt-BR/docs/Web/JavaScript)
  [![Firebase](https://img.shields.io/badge/Firebase-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)

</div>

---

## Sobre o projeto

Sistema de gestão interna desenvolvido para clínicas de saúde. Consolida em uma única plataforma o controle financeiro, agendamento, avaliação de pacientes e gestão de equipe — substituindo planilhas e processos manuais.

> Sistema de uso interno. O acesso é restrito a usuários autenticados.

---

## Módulos

| Módulo | Descrição |
|--------|-----------|
| **Dashboard** | Visão geral de produção, metas e métricas do período |
| **Caixa** | Controle de entradas, saídas e fechamento diário |
| **Financeiro** | Relatórios financeiros e repasses por profissional |
| **Exames** | Gestão de exames solicitados e laudos |
| **Orçamentos** | Criação e acompanhamento de orçamentos de pacientes |
| **Contratos** | Controle de contratos mensais e repasses |
| **Cronograma** | Agenda e programação interna da clínica |
| **NPS** | Coleta e análise de satisfação de pacientes |
| **Conciliação** | Conferência de caixa e extratos bancários |
| **Emissão de notas** | Preparação e conferência de lotes |
| **Fechamento** | Repasses e recibos por profissional |
| **Pessoas e cadastros** | Cadastro central, parceiros e catálogos |
| **Líder** | Formulário de relatório acessado por link |
| **Admin** | Painel administrativo e controle de acesso por perfil |

---

## Stack

- **Frontend:** HTML5, CSS3, JavaScript (Vanilla)
- **Banco de dados:** Firebase Realtime Database
- **Autenticação:** Firebase Authentication
- **Hospedagem:** GitHub Pages
- **Ícones:** Font Awesome 6 / Google Fonts (Inter)

---

## Estrutura do projeto

```
Projeto_Portal_Clinica/
├── assets/                  # Imagens e ícones
│   └── favicon.png
├── css/
│   ├── portal-theme.css     # Componentes e tokens compartilhados
│   └── pages/               # Estilos específicos de cada página
├── js/
│   ├── firebase-config.js   # Configuração do Firebase (SDK client)
│   ├── shared-utils.js      # Utilitários compartilhados entre páginas
│   └── pages/               # Scripts das páginas separados do HTML
├── pages/                   # Páginas internas do sistema
│   ├── dashboard.html
│   ├── caixa.html
│   ├── financeiro.html
│   ├── exames.html
│   ├── orcamentos.html
│   ├── contratos.html
│   ├── cronograma.html
│   ├── nps.html
│   ├── admin.html
│   ├── fechamento.html
│   └── 404.html
├── data/
│   └── exams-seed.json      # Dados iniciais de exames
├── index.html               # Entrada (redireciona para login)
├── login.html               # Autenticação e portal de acesso
└── tests/                   # Regressões locais com dados simulados
```

---

## Integração entre módulos

O portal mantém os endereços HTML como pontos de entrada. O Dashboard também abre módulos da mesma origem com `?embed=1`. A comunicação com o painel verifica a origem e a janela de origem. As páginas internas continuam responsáveis pelo carregamento da sessão e pelos controles de cada módulo.

As folhas CSS específicas carregam nos pontos em que os estilos eram declarados. Scripts clássicos mantêm a execução em ordem. Scripts modulares continuam carregando separadamente com o Firebase modular 11.6.0. Estilos de impressão em relatórios gerados continuam junto aos modelos de impressão.

## Segurança

- As páginas verificam a sessão e as permissões de interface. A autorização para acessar dados depende das regras configuradas no Firebase.
- A configuração do SDK web está em `js/firebase-config.js`. Para saber quais regras e proteções estão ativas, consulte a configuração do ambiente correspondente.
- Use dados simulados em testes locais. A abertura das páginas com a configuração padrão pode iniciar chamadas aos serviços configurados.

## Testes locais

Execute com Node.js 24, a partir da raiz do projeto:

```sh
node --test --test-isolation=none tests/*.test.cjs
```

A suíte cobre a atualização parcial do perfil no painel administrativo, o pareamento de valores, a geração do registro de conciliação a impressão da folha semanal do cronograma e a navegação por teclado no menu móvel do Dashboard. Os testes de perfil e troca de sessão do Caixa simulam o Firebase em memória.

---

## Publicação

Revise o PR e valide uma cópia isolada com Firebase simulado ou de homologação. Confira login com os perfis autorizados, Dashboard, Caixa, Fechamento, cronograma, impressão e orçamentos em desktop e celular. Verifique os caminhos dos arquivos estáticos sob o prefixo do GitHub Pages.

O GitHub Pages publica a partir da `main`. Autorize a mesclagem somente após a validação e verifique a execução da publicação no GitHub. Se surgir uma regressão, abra um PR de reversão do merge.

---

## Licença

MIT © [Raphael Morais](https://github.com/RaphaelMorais03)
